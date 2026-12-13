"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/adapters/local-telemetry.ts
var local_telemetry_exports = {};
__export(local_telemetry_exports, {
  collectLocalTelemetry: () => collectLocalTelemetry,
  gpuSysfs: () => gpuSysfs,
  readHwmon: () => readHwmon
});
async function value(file, divisor = 1) {
  try {
    return numeric(await (0, import_promises12.readFile)(file, "utf8"), divisor);
  } catch {
    return;
  }
}
async function dirs(root) {
  try {
    return await (0, import_promises12.readdir)(root);
  } catch {
    return [];
  }
}
async function cpuCounters() {
  try {
    const fields = (await (0, import_promises12.readFile)("/proc/stat", "utf8")).split("\n")[0].trim().split(/\s+/).slice(1).map(Number);
    if (fields.length < 8 || fields.some((n) => !Number.isFinite(n))) return;
    return { total: fields.slice(0, 8).reduce((a, b) => a + b, 0), idle: fields[3] + fields[4] };
  } catch {
    return;
  }
}
async function gpuSysfs(drmRoot = "/sys/class/drm") {
  const result2 = [];
  for (const name of (await dirs(drmRoot)).filter((name2) => /^card\d+$/.test(name2)).slice(0, 16)) {
    const root = (0, import_node_path12.join)(drmRoot, name, "device");
    let vendor = "";
    try {
      vendor = (await (0, import_promises12.readFile)((0, import_node_path12.join)(root, "vendor"), "utf8")).trim();
    } catch {
      continue;
    }
    if (vendor !== "0x1002") continue;
    const sensors = await dirs((0, import_node_path12.join)(root, "hwmon"));
    const hwmon = sensors[0] ? (0, import_node_path12.join)(root, "hwmon", sensors[0]) : void 0;
    const [utilization, memoryUsedBytes, memoryTotalBytes, temperatureC, powerWatts] = await Promise.all([
      value((0, import_node_path12.join)(root, "gpu_busy_percent")),
      value((0, import_node_path12.join)(root, "mem_info_vram_used")),
      value((0, import_node_path12.join)(root, "mem_info_vram_total")),
      hwmon ? value((0, import_node_path12.join)(hwmon, "temp1_input"), 1e3) : void 0,
      hwmon ? value((0, import_node_path12.join)(hwmon, "power1_average"), 1e6) : void 0
    ]);
    let clockMHz;
    if (hwmon) {
      for (const label of (await dirs(hwmon)).filter((f) => /^freq\d+_label$/.test(f))) {
        if ((await (0, import_promises12.readFile)((0, import_node_path12.join)(hwmon, label), "utf8").catch(() => "")).trim().toLowerCase() === "sclk")
          clockMHz = await value((0, import_node_path12.join)(hwmon, label.replace("_label", "_input")), 1e6);
        if (clockMHz !== void 0) break;
      }
    }
    if (clockMHz === void 0) {
      const table = await (0, import_promises12.readFile)((0, import_node_path12.join)(root, "pp_dpm_sclk"), "utf8").catch(() => "");
      const active = /^\s*\d+:\s*([\d.]+)\s*MHz\s+\*\s*$/im.exec(table);
      if (active) clockMHz = numeric(active[1]);
    }
    result2.push({ name: `AMD ${name}`, vendor: "amd", utilization, memoryUsedBytes, memoryTotalBytes, temperatureC, powerWatts, clockMHz });
  }
  return result2;
}
async function readHwmon(hwmonRoot = "/sys/class/hwmon") {
  let cpuTempC, nvmeCompositeC, fanRpm;
  for (const directory of (await dirs(hwmonRoot)).sort().slice(0, 64)) {
    const root = (0, import_node_path12.join)(hwmonRoot, directory);
    const sensor = (await (0, import_promises12.readFile)((0, import_node_path12.join)(root, "name"), "utf8").catch(() => "")).trim();
    if (!sensor) continue;
    const files = await dirs(root);
    if (sensor === "nvme" || ["coretemp", "k10temp", "zenpower", "cpu_thermal"].includes(sensor)) {
      for (const input of files.filter((f) => /^temp\d+_input$/.test(f)).slice(0, 32)) {
        if (sensor === "nvme") {
          const label = await (0, import_promises12.readFile)((0, import_node_path12.join)(root, input.replace("_input", "_label")), "utf8").catch(() => "");
          if (label.trim().toLowerCase() !== "composite") continue;
        }
        const c = await value((0, import_node_path12.join)(root, input), 1e3);
        if (c === void 0 || c > 150) continue;
        if (sensor === "nvme") nvmeCompositeC = Math.max(nvmeCompositeC ?? c, c);
        else cpuTempC = Math.max(cpuTempC ?? c, c);
      }
    }
    if (fanRpm === void 0 && !["amdgpu", "nouveau", "nvidia", "nvme"].includes(sensor)) {
      for (const input of files.filter((f) => /^fan\d+_input$/.test(f)).sort()) {
        const rpm = await value((0, import_node_path12.join)(root, input));
        if (rpm !== void 0) {
          fanRpm = rpm;
          break;
        }
      }
    }
  }
  return { cpuTempC, nvmeCompositeC, fanRpm };
}
async function nvidia(signal) {
  const result2 = await exec2("nvidia-smi", ["--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total,power.draw,clocks.current.sm,fan.speed", "--format=csv,noheader,nounits"], { timeout: 2500, maxBuffer: 64 * 1024, signal, env: { PATH: "/usr/local/bin:/usr/bin:/bin" } });
  return result2.stdout.trim().split("\n").filter(Boolean).slice(0, 16).flatMap((line) => {
    const row = line.split(",").map((p) => p.trim());
    if (row.length !== 8) return [];
    const [name, ...fields] = row;
    const values = fields.map((x) => numeric(x));
    const keys = ["utilization", "temperatureC", "memoryUsedBytes", "memoryTotalBytes", "powerWatts", "clockMHz", "fanPercent"];
    const gpu = { name: name.slice(0, 180), vendor: "nvidia" };
    keys.forEach((key, i) => {
      if (values[i] !== void 0) gpu[key] = values[i] * (key.startsWith("memory") ? 1024 ** 2 : 1);
    });
    return [gpu];
  });
}
async function network() {
  const addresses = (0, import_node_os8.networkInterfaces)();
  const names = (await dirs("/sys/class/net")).filter((name) => name !== "lo" && /^[A-Za-z0-9_.:@-]{1,64}$/.test(name)).slice(0, 128);
  return await Promise.all(names.map(async (name) => {
    const root = (0, import_node_path12.join)("/sys/class/net", name), result2 = { name };
    const observedAddresses = [...new Set((addresses[name] ?? []).map((row) => row.cidr ?? row.address).filter(Boolean))];
    if (observedAddresses.length) result2.addresses = observedAddresses.slice(0, 32);
    let state = "";
    try {
      state = (await (0, import_promises12.readFile)((0, import_node_path12.join)(root, "operstate"), "utf8")).trim();
    } catch {
    }
    if (state === "up") result2.up = true;
    else if (["down", "notpresent", "lowerlayerdown", "dormant"].includes(state)) result2.up = false;
    else {
      const carrier = await value((0, import_node_path12.join)(root, "carrier"));
      if (carrier === 0 || carrier === 1) result2.up = carrier === 1;
    }
    try {
      const mac = (await (0, import_promises12.readFile)((0, import_node_path12.join)(root, "address"), "utf8")).trim();
      if (/^(?:[a-f0-9]{2}:){5}[a-f0-9]{2}$/i.test(mac)) result2.mac = mac;
    } catch {
    }
    const [speed, rx, tx, rxErrors, txErrors] = await Promise.all([
      value((0, import_node_path12.join)(root, "speed")),
      value((0, import_node_path12.join)(root, "statistics", "rx_bytes")),
      value((0, import_node_path12.join)(root, "statistics", "tx_bytes")),
      value((0, import_node_path12.join)(root, "statistics", "rx_errors")),
      value((0, import_node_path12.join)(root, "statistics", "tx_errors"))
    ]);
    if (speed !== void 0) result2.speedMbps = speed;
    for (const [key, n] of [["rxBytes", rx], ["txBytes", tx], ["rxErrors", rxErrors], ["txErrors", txErrors]]) {
      if (n !== void 0 && Number.isSafeInteger(n)) result2[key] = n;
    }
    return result2;
  }));
}
async function collectLocalTelemetry(signal) {
  signal?.throwIfAborted();
  const totalBytes = (0, import_node_os8.totalmem)(), freeBytes = (0, import_node_os8.freemem)();
  const result2 = { schema: "yed1z.telemetry.v1", hostname: (0, import_node_os8.hostname)(), observedAt: (/* @__PURE__ */ new Date()).toISOString(), cpu: {}, memory: { totalBytes, usedBytes: Math.max(0, totalBytes - freeBytes) }, gpus: [], errors: [] };
  try {
    const info = await (0, import_promises12.readFile)("/proc/meminfo", "utf8");
    const total = /^MemTotal:\s+(\d+)\s+kB$/m.exec(info), available = /^MemAvailable:\s+(\d+)\s+kB$/m.exec(info);
    if (total && available) result2.memory = { totalBytes: Number(total[1]) * 1024, usedBytes: Math.max(0, Number(total[1]) - Number(available[1])) * 1024 };
  } catch {
  }
  const first = await cpuCounters();
  const sampling = (async () => {
    if (!first) return;
    await new Promise((resolve) => setTimeout(resolve, 120));
    const second = await cpuCounters();
    const delta = second ? second.total - first.total : 0;
    if (second && delta > 0) result2.cpu.utilization = Math.max(0, Math.min(100, (1 - (second.idle - first.idle) / delta) * 100));
  })();
  const [nv, amd] = await Promise.allSettled([nvidia(signal), gpuSysfs()]);
  if (nv.status === "fulfilled") result2.gpus.push(...nv.value);
  if (amd.status === "fulfilled") result2.gpus.push(...amd.value);
  if (!result2.gpus.length) result2.errors.push("gpu_sensor_unavailable");
  const sensors = await readHwmon();
  result2.cpu.temperatureC = sensors.cpuTempC;
  if (sensors.fanRpm !== void 0) result2.cooling = { fanRpm: sensors.fanRpm };
  result2.disk = { nvmeCompositeC: sensors.nvmeCompositeC };
  try {
    const info = await (0, import_promises12.statfs)("/");
    result2.disk.totalBytes = info.blocks * info.bsize;
    result2.disk.usedBytes = (info.blocks - info.bfree) * info.bsize;
  } catch {
    result2.errors.push("disk_sensor_unavailable");
  }
  try {
    result2.network = await network();
    if (!result2.network.length) result2.errors.push("network_sensor_unavailable");
  } catch {
    result2.errors.push("network_sensor_unavailable");
  }
  await sampling;
  signal?.throwIfAborted();
  result2.observedAt = (/* @__PURE__ */ new Date()).toISOString();
  return result2;
}
var import_promises12, import_node_os8, import_node_path12, import_node_child_process5, import_node_util3, exec2, numeric;
var init_local_telemetry = __esm({
  "src/adapters/local-telemetry.ts"() {
    "use strict";
    import_promises12 = require("node:fs/promises");
    import_node_os8 = require("node:os");
    import_node_path12 = require("node:path");
    import_node_child_process5 = require("node:child_process");
    import_node_util3 = require("node:util");
    exec2 = (0, import_node_util3.promisify)(import_node_child_process5.execFile);
    numeric = (value2, divisor = 1) => {
      const n = Number(value2.trim());
      return value2.trim() && Number.isFinite(n) && n >= 0 ? n / divisor : void 0;
    };
  }
});

// vscode/src/extension.ts
var extension_exports = {};
__export(extension_exports, {
  CommandView: () => CommandView,
  activate: () => activate,
  deactivate: () => deactivate
});
module.exports = __toCommonJS(extension_exports);

// web/transport-limits.ts
function isConversationTransfer(method, path18) {
  if (typeof path18 !== "string") return false;
  return (method === "PUT" || method === "GET") && /^\/api\/projects\/[a-zA-Z0-9_-]+\/drafts\/[a-zA-Z0-9_-]+$/.test(path18) || (method === "PATCH" || method === "GET") && /^\/api\/conversations\/[a-zA-Z0-9_-]+\/queue\/[a-zA-Z0-9_-]+$/.test(path18) || method === "POST" && /^\/api\/conversations\/[a-zA-Z0-9_-]+\/(?:messages|rewrite)$/.test(path18);
}
function gatewayTimeoutMs(method, path18) {
  return isConversationTransfer(method, path18) ? 3e5 : 12e4;
}

// vscode/src/extension.ts
var vscode6 = __toESM(require("vscode"), 1);
var import_node_crypto12 = require("node:crypto");
var import_node_os14 = require("node:os");
var import_node_path19 = __toESM(require("node:path"), 1);

// web/download.ts
function isDeliveryDownload(path18) {
  return /^\/api\/artifacts\/[a-zA-Z0-9_-]+\/download$/.test(path18) || /^\/api\/conversations\/[a-zA-Z0-9_-]+\/deliveries\/download\?revision=[a-f0-9]{64}$/.test(path18);
}
function downloadFilename(input) {
  const basename2 = input.replaceAll("\\", "/").split("/").pop() ?? "";
  const name = basename2.replace(/[\x00-\x1f\x7f<>:"|?*]/g, "_").trim().replace(/[. ]+$/g, "") || "download";
  if (name.length <= 180) return name;
  const extension = name.match(/\.[a-zA-Z0-9]{1,12}$/)?.[0] ?? "";
  return name.slice(0, 180 - extension.length) + extension;
}
var maxDownload = 70 * 1024 * 1024;
async function downloadBytes(response) {
  if (!response.body || Number(response.headers.get("content-length")) > maxDownload) {
    await response.body?.cancel();
    throw new Error("Download non disponibile o troppo grande.");
  }
  const chunks = [];
  const reader = response.body.getReader();
  let length = 0;
  try {
    for (; ; ) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.byteLength;
      if (length > maxDownload) throw new Error("Download troppo grande.");
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel().catch(() => {
    });
  }
  const data = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return data;
}

// src/shared/attachment-formats.ts
var MAX_TEXT_ATTACHMENT_BYTES = 1024 * 1024;
var MAX_BINARY_ATTACHMENT_BYTES = 5 * MAX_TEXT_ATTACHMENT_BYTES;
var MAX_ATTACHMENT_REQUEST_BYTES = 7 * MAX_TEXT_ATTACHMENT_BYTES;
var ATTACHMENT_BINARY_MIME = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif"
};
function attachmentExtension(name) {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}
function binaryAttachmentMime(name) {
  const extension = attachmentExtension(name);
  if (Object.hasOwn(ATTACHMENT_BINARY_MIME, extension))
    return ATTACHMENT_BINARY_MIME[extension];
}
var ATTACHMENT_ACCEPT = [
  ".txt",
  ".md",
  ".markdown",
  ".mdx",
  ".rst",
  ".json",
  ".jsonl",
  ".csv",
  ".tsv",
  ".xml",
  ".html",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".css",
  ".py",
  ".go",
  ".rs",
  ".yaml",
  ".yml",
  ".toml",
  ".ini",
  ".log",
  "text/*",
  "application/json",
  "application/xml",
  ...Object.keys(ATTACHMENT_BINARY_MIME).map((extension) => "." + extension),
  ...new Set(Object.values(ATTACHMENT_BINARY_MIME))
].join(",");
function rasterBytes(content, mime, limit = MAX_BINARY_ATTACHMENT_BYTES) {
  if (!content || content.length > Math.ceil(limit / 3) * 4 || content.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) return;
  const bytes = content.length / 4 * 3 - (content.endsWith("==") ? 2 : content.endsWith("=") ? 1 : 0);
  if (bytes > limit || btoa(atob(content.slice(-4))) !== content.slice(-4)) return;
  const header = atob(content.slice(0, 24));
  switch (mime) {
    case "image/png":
      if (bytes >= 33 && header.startsWith("\x89PNG\r\n\n") && header.slice(12, 16) === "IHDR") return bytes;
      break;
    case "image/jpeg":
      if (bytes >= 4 && header.startsWith("\xFF\xD8\xFF")) return bytes;
      break;
    case "image/gif":
      if (bytes >= 13 && /^GIF8[79]a/.test(header)) return bytes;
      break;
    case "image/webp":
      if (bytes >= 16 && header.startsWith("RIFF") && header.slice(8, 12) === "WEBP") return bytes;
  }
}

// vscode/src/client.ts
function gatewayUrl(raw) {
  const url = new URL(raw);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== "/" && url.pathname !== "") throw new Error("Indica solo l\u2019origine del gateway, senza credenziali o percorsi.");
  if (url.protocol === "http:" && !/^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.[\d.]+|192\.168\.[\d.]+|172\.(1[6-9]|2\d|3[01])\.[\d.]+)$/.test(url.hostname) && !url.hostname.endsWith(".local")) throw new Error("Per un gateway pubblico \xE8 richiesto HTTPS.");
  return url.origin;
}
function apiPath(raw) {
  if (typeof raw !== "string" || raw.length > 8192 || !raw.startsWith("/api/") || /[\\#\s]/.test(raw)) throw new Error("Percorso API non consentito.");
  const pathname = raw.split("?")[0];
  const configuredServer = /^\/api\/workbench\/servers\/configured(?:%3[aA]|:)[a-zA-Z0-9_-]+(?:\/(?:tree|file|verify|repositories|folders|conversations|terminals|files\/find))?$/.test(pathname);
  if (pathname.includes("%") && !configuredServer || pathname.split("/").some((part) => part === "." || part === "..")) throw new Error("Percorso API non consentito.");
  const url = new URL(raw, "https://yed1z.invalid");
  if (url.origin !== "https://yed1z.invalid" || !configuredServer && !/^\/api\/[a-zA-Z0-9_\/-]+$/.test(url.pathname)) throw new Error("Percorso API non consentito.");
  if (url.search) {
    const fields = [...url.searchParams.keys()];
    const eventPath = url.pathname === "/api/events" || /^\/api\/runs\/[a-zA-Z0-9_-]+\/events$/.test(url.pathname);
    const eventCursor = eventPath && fields.length === 1 && fields[0] === "after" && /^\d{1,15}$/.test(url.searchParams.get("after") ?? "");
    const sourcePath = /^\/api\/projects\/[a-zA-Z0-9_-]+\/knowledge\/sources\/[a-zA-Z0-9_-]+$/.test(url.pathname);
    const uniqueKeys = new Set(fields).size === fields.length;
    const params = url.searchParams;
    const filesPath = /^\/api\/projects\/[a-zA-Z0-9_-]+\/(?:files|file)$/.test(url.pathname) || /^\/api\/workbench\/servers\/(?:configured(?:%3[aA]|:))?[a-zA-Z0-9_-]+\/(?:tree|file)$/.test(url.pathname);
    const filesQuery = filesPath && uniqueKeys && fields.every((field) => {
      const value2 = params.get(field);
      return field === "path" && value2.length <= 4096 && !/[\\\x00-\x1f\x7f]/.test(value2) && !value2.split("/").includes("..") || field === "cursor" && /^[a-zA-Z0-9_-]{1,4096}$/.test(value2) || field === "view" && value2 === "explorer" && !url.pathname.endsWith("/file");
    });
    const sourceHash = sourcePath && uniqueKeys && /^[a-f0-9]{64}$/i.test(params.get("hash") ?? "") && fields.every((field) => field === "hash" || field === "historical" && params.get(field) === "true" || field === "revision" && /^\d{1,10}$/.test(params.get(field)));
    const chatIndex = url.pathname === "/api/bootstrap" && uniqueKeys && params.get("threads") === "index" && fields.every((k) => k === "threads" || k === "limit" && /^\d{1,3}$/.test(params.get(k)) && Number(params.get(k)) >= 1 && Number(params.get(k)) <= 250 || k === "selected" && /^[a-zA-Z0-9_-]{1,200}$/.test(params.get(k)));
    const messagePage = /^\/api\/conversations\/[a-zA-Z0-9_-]+\/window$/.test(url.pathname) && /^\?before=\d{1,10}$/.test(url.search);
    const serverThreads = /^\/api\/workbench\/servers\/(?:configured(?:%3[aA]|:))?[a-zA-Z0-9_-]+\/conversations$/.test(url.pathname);
    const fileSearch = /^\/api\/(?:workbench\/servers\/(?:configured(?:%3[aA]|:))?[a-zA-Z0-9_-]+|projects\/[a-zA-Z0-9_-]+)\/files\/find$/.test(url.pathname) && uniqueKeys && !!params.get("q") && fields.every((field) => field === "q" && params.get(field).length <= 500 && !/[\x00-\x1f\x7f]/.test(params.get(field)) || field === "view" && params.get(field) === "explorer" || field === "path" && url.pathname.startsWith("/api/workbench/servers/") && params.get(field).length <= 4096 && !/[\\\x00-\x1f\x7f]/.test(params.get(field)) && !params.get(field).split("/").includes(".."));
    const conversationPage = (url.pathname === "/api/conversations" || serverThreads) && uniqueKeys && fields.every((field) => {
      const value2 = params.get(field);
      if (field === "q") return value2.length <= 500 && !/[\x00-\x1f\x7f]/.test(value2);
      if (field === "device") return url.pathname === "/api/workbench/servers/desktop/conversations" && /^[a-f0-9]{64}$/.test(value2);
      if (field === "archived") return serverThreads && value2 === "1";
      if (field === "projectId") return !serverThreads && /^[a-zA-Z0-9_-]{1,200}$/.test(value2);
      if (field === "scope") return value2 === "mine" || value2 === "team";
      if (field === "cursor") return /^[a-zA-Z0-9_-]{1,2048}$/.test(value2);
      return field === "limit" && /^\d{1,3}$/.test(value2) && Number(value2) > 0 && Number(value2) <= 100;
    });
    const teamPage = /^\/api\/runs\/[a-zA-Z0-9_-]+\/tasks(?:\/[a-zA-Z0-9_-]+\/messages)?$/.test(url.pathname) && uniqueKeys && fields.every((field) => field === "cursor" && /^\d{1,8}$/.test(params.get(field)) || field === "limit" && /^\d{1,3}$/.test(params.get(field)) && Number(params.get(field)) > 0 && Number(params.get(field)) <= 100);
    const history = (url.pathname === "/api/runs" || url.pathname === "/api/evidence") && uniqueKeys && fields.every((field) => {
      const value2 = params.get(field);
      if (field === "cursor") return /^[a-zA-Z0-9_-]+$/.test(value2);
      if (field === "limit") return /^\d{1,4}$/.test(value2) && Number(value2) > 0 && Number(value2) <= (url.pathname === "/api/runs" ? 200 : 1e3);
      return (field === "projectId" || field === (url.pathname === "/api/runs" ? "conversationId" : "runId")) && /^[a-zA-Z0-9_-]+$/.test(value2);
    });
    const journey = /^\/api\/projects\/[a-zA-Z0-9_-]+\/journey(?:\/[a-zA-Z0-9_-]+(?:\/notes)?)?$/.test(url.pathname) && uniqueKeys && fields.every((field) => {
      const value2 = params.get(field);
      return field === "limit" && /^\d{1,3}$/.test(value2) && Number(value2) > 0 && Number(value2) <= 100 || field === "cursor" && /^[a-zA-Z0-9_-]{1,1600}$/.test(value2);
    });
    const candidatePage = /^\/api\/projects\/[a-zA-Z0-9_-]+\/candidates$/.test(url.pathname) && fields.length === 1 && fields[0] === "before" && /^[1-9]\d{0,14}$/.test(params.get("before") ?? "");
    if (!filesQuery && !fileSearch && !chatIndex && !messagePage && !conversationPage && !teamPage && !eventCursor && !sourceHash && !history && !journey && !candidatePage && !isDeliveryDownload(raw)) throw new Error("Parametri API non consentiti.");
  }
  return url.pathname + url.search;
}
async function boundedJson(response) {
  if (!response.body) return null;
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let text = "", bytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 16e6) throw new Error("Risposta del gateway troppo grande.");
      text += decoder.decode(part.value, { stream: true });
    }
    text += decoder.decode();
    return JSON.parse(text);
  } finally {
    await reader.cancel().catch(() => {
    });
  }
}
async function consumeEvents(response, onEvent, signal) {
  if (!response.body || !response.headers.get("content-type")?.includes("text/event-stream")) throw new Error("Streaming del gateway non disponibile.");
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = "", data = [], size2 = 0;
  const dispatch = () => {
    if (data.length) {
      const parsed = JSON.parse(data.join("\n"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Evento non valido.");
      onEvent(parsed);
    }
    data = [];
    size2 = 0;
  };
  const line = (value2) => {
    if (!value2) dispatch();
    else if (value2.startsWith("data:")) {
      const text = value2.slice(5).replace(/^ /, "");
      size2 += text.length;
      if (size2 > 2e6) throw new Error("Evento troppo grande.");
      data.push(text);
    }
  };
  const abort = () => {
    void reader.cancel();
  };
  signal.addEventListener("abort", abort, { once: true });
  try {
    while (true) {
      signal.throwIfAborted();
      const part = await reader.read();
      if (part.done) break;
      buffer += decoder.decode(part.value, { stream: true });
      if (buffer.length > 2e6) throw new Error("Evento troppo grande.");
      let boundary;
      while ((boundary = buffer.indexOf("\n")) >= 0) {
        line(buffer.slice(0, boundary).replace(/\r$/, ""));
        buffer = buffer.slice(boundary + 1);
      }
    }
    buffer += decoder.decode();
    if (buffer) line(buffer);
    if (data.length) dispatch();
    signal.throwIfAborted();
  } finally {
    signal.removeEventListener("abort", abort);
    await reader.cancel().catch(() => {
    });
  }
}
var EditorConnectionDenied = class extends Error {
};
function secureEditorEndpoint(endpoint2) {
  const url = new URL(endpoint2);
  if (url.protocol !== "https:" && !/^(?:localhost|127\.0\.0\.1|\[::1\])$/u.test(url.hostname))
    throw new Error("Per collegare la cartella da un altro computer usa un gateway HTTPS.");
}
var GatewayClient = class {
  endpoint;
  token;
  constructor(endpoint2, token) {
    this.endpoint = gatewayUrl(endpoint2);
    this.token = token;
  }
  async editorRequest(projectId, action, body, signal) {
    secureEditorEndpoint(this.endpoint);
    if (!/^[a-zA-Z0-9_-]{1,200}$/u.test(projectId)) throw new Error("Progetto non valido.");
    const response = await fetch(this.endpoint + "/api/editor-workspaces/" + projectId + "/" + action, {
      method: "POST",
      signal: AbortSignal.any([signal, AbortSignal.timeout(16e3)]),
      redirect: "error",
      headers: { Authorization: "Bearer " + this.token, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const data = await boundedJson(response);
    if ([401, 403, 404].includes(response.status)) throw new EditorConnectionDenied(data?.error ?? "Accesso alla cartella di VS Code revocato.");
    if (!response.ok) throw new Error(data?.error ?? "Connessione alla cartella di VS Code non riuscita.");
    return data;
  }
  async request(method, path18, body, signal) {
    const target = apiPath(path18);
    const scopedPut = method === "PUT" && [
      /^\/api\/projects\/[a-zA-Z0-9_-]+\/journey\/[a-zA-Z0-9_-]+\/share$/,
      /^\/api\/accounts\/[a-zA-Z0-9_-]+\/delegates$/,
      /^\/api\/projects\/[a-zA-Z0-9_-]+\/drafts\/[a-zA-Z0-9_-]+$/,
      /^\/api\/conversations\/[a-zA-Z0-9_-]+\/checkpoint$/,
      /^\/api\/projects\/[a-zA-Z0-9_-]+\/team-profile$/,
      /^\/api\/runs\/[a-zA-Z0-9_-]+\/grants$/
    ].some((pattern) => pattern.test(target));
    if (!scopedPut && !["GET", "POST", "PATCH", "DELETE"].includes(method)) throw new Error("Metodo API non consentito.");
    const text = method === "GET" ? void 0 : JSON.stringify(body ?? {});
    const limit = method === "POST" && target === "/api/artifacts" ? MAX_ATTACHMENT_REQUEST_BYTES : isConversationTransfer(method, target) ? 7 * 1024 * 1024 : 3e6;
    if (text && Buffer.byteLength(text) > limit) throw new Error("Richiesta troppo grande.");
    return await fetch(this.endpoint + target, { method, signal, redirect: "error", headers: { Authorization: "Bearer " + this.token, "Content-Type": "application/json", "X-Client-App": "yed1z-vscode" }, ...text === void 0 ? {} : { body: text } });
  }
};

// vscode/src/workbench-host.ts
var vscode = __toESM(require("vscode"), 1);
var import_promises = require("node:fs/promises");
var import_node_crypto2 = require("node:crypto");
var import_node_os = require("node:os");
var import_node_path = __toESM(require("node:path"), 1);

// src/util.ts
var import_node_crypto = require("node:crypto");
var now = () => (/* @__PURE__ */ new Date()).toISOString();
var hash = (text) => (0, import_node_crypto.createHash)("sha256").update(text).digest("hex");
var AppError = class extends Error {
  status;
  code;
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
};
function assert(condition, status, code, message) {
  if (!condition)
    throw new AppError(status, code, message);
}
function str(value2, name, max = 200, empty = false) {
  assert(typeof value2 === "string" && !value2.includes("\0") && value2.length <= max && (empty || value2.trim().length), 400, "INVALID", `${name} non valido.`);
  return value2;
}

// src/workbench-server-import.ts
var identifier = /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,249}$/u;
var host = /^[a-zA-Z0-9_][a-zA-Z0-9_.:-]{0,249}$/u;
function previewSshImport(text) {
  assert(typeof text === "string" && Buffer.byteLength(text) <= 128e3 && !text.includes("\0"), 400, "SSH_IMPORT", "Configurazione SSH testuale fino a 128 KB richiesta.");
  assert(!text.includes("PRIVATE KEY-----"), 400, "SSH_IMPORT_KEY", "Importa soltanto il file config SSH, senza chiavi private.");
  const result2 = { aliases: [], diagnostics: [] };
  const blocks = [];
  let current = { patterns: ["*"], values: /* @__PURE__ */ new Map(), diagnostics: [] };
  blocks.push(current);
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^(\S+?)(?:\s*=\s*|\s+)(.*?)\s*$/u.exec(line);
    if (!match) {
      result2.diagnostics.push("Una riga non \xE8 interpretabile; verifica il file originale.");
      continue;
    }
    const keyword = match[1].toLowerCase(), value2 = match[2].replace(/\s+#.*$/u, "").trim();
    if (keyword === "host") {
      const patterns = value2.split(/\s+/u);
      current = { patterns, values: /* @__PURE__ */ new Map(), diagnostics: [] };
      blocks.push(current);
    } else if (keyword === "match") {
      result2.diagnostics.push("Match non importato: le condizioni devono essere configurate dall\u2019operatore sul coordinator.");
      current = { patterns: [], values: /* @__PURE__ */ new Map(), diagnostics: [] };
      blocks.push(current);
    } else if (keyword === "include") {
      result2.diagnostics.push("Include non espanso: importa separatamente il file incluso.");
    } else if (keyword === "proxycommand" || keyword === "localcommand" || keyword === "remotecommand") {
      current.diagnostics.push(keyword + " non importato n\xE9 eseguito; richiede configurazione fidata sul coordinator.");
    } else if (["hostname", "user", "port", "identityfile", "proxyjump"].includes(keyword)) {
      if (!current.values.has(keyword)) current.values.set(keyword, value2.replace(/^"(.*)"$/u, "$1"));
    }
  }
  const aliases = [...new Set(blocks.flatMap((block) => block.patterns).filter((pattern) => identifier.test(pattern)))];
  assert(aliases.length <= 256, 400, "SSH_IMPORT", "Al massimo 256 alias per importazione.");
  function applies(pattern, alias) {
    if (!/^[a-zA-Z0-9_.*?!-]+$/u.test(pattern)) return false;
    return new RegExp("^" + pattern.replace(/[.+^${}()|[\]\\]/gu, "\\$&").replace(/\*/gu, ".*").replace(/\?/gu, ".") + "$", "iu").test(alias);
  }
  for (const alias of aliases) {
    const values = /* @__PURE__ */ new Map(), diagnostics = [];
    for (const block of blocks) {
      if (block.patterns.some((pattern) => pattern.startsWith("!") && applies(pattern.slice(1), alias)) || !block.patterns.some((pattern) => !pattern.startsWith("!") && applies(pattern, alias))) continue;
      for (const [key, value2] of block.values) if (!values.has(key)) values.set(key, value2);
      diagnostics.push(...block.diagnostics);
    }
    const hostname7 = values.get("hostname") || alias, username = values.get("user"), rawPort = values.get("port"), proxyJump = values.get("proxyjump");
    const valid = host.test(hostname7) && (!username || identifier.test(username)) && (!rawPort || /^\d{1,5}$/u.test(rawPort) && Number(rawPort) > 0 && Number(rawPort) <= 65535);
    if (!valid) diagnostics.push("Host, utente o porta richiedono verifica manuale; nessuna espansione di variabili \xE8 eseguita.");
    if (proxyJump) diagnostics.push("ProxyJump richiede un alias gi\xE0 configurato e verificato sul coordinator.");
    const item = {
      alias,
      hostname: host.test(hostname7) ? hostname7 : void 0,
      username: username && identifier.test(username) ? username : void 0,
      port: rawPort && /^\d{1,5}$/u.test(rawPort) ? Number(rawPort) : void 0,
      identityConfigured: values.has("identityfile"),
      supported: valid && diagnostics.length === 0,
      diagnostics
    };
    if (proxyJump && /^[a-zA-Z0-9_.@,:-]{1,250}$/u.test(proxyJump)) item.proxyJump = proxyJump;
    result2.aliases.push(item);
  }
  result2.diagnostics = [...new Set(result2.diagnostics)];
  return result2;
}

// src/shared/folder-name.ts
function validFolderName(value2) {
  return typeof value2 === "string" && value2.length > 0 && value2.length <= 120 && value2 === value2.trim() && !/[<>:"/\\|?*\p{Cc}]/u.test(value2) && !value2.endsWith(".") && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(value2);
}

// vscode/src/workbench-host.ts
function runsOnEditorHost() {
  return !vscode.env.remoteName || vscode.extensions?.getExtension("funboy.haloforge")?.extensionKind !== vscode.ExtensionKind.UI;
}
function hostFolders() {
  if (!runsOnEditorHost()) return [];
  const folders = vscode.workspace.workspaceFolders ?? [];
  const remote = vscode.env.remoteName ? folders.filter((folder) => folder.uri.scheme === "vscode-remote") : [];
  return remote.length ? remote : folders.filter((folder) => folder.uri.scheme === "file");
}
function activeEditorFolder(folders) {
  const uri = vscode.window.activeTextEditor?.document.uri;
  const active = uri && vscode.workspace.getWorkspaceFolder(uri);
  return folders.find((folder) => active && folder.uri.toString() === active.uri.toString());
}
function currentEditorFolder(folders = hostFolders()) {
  return activeEditorFolder(folders) ?? folders[0];
}
async function editorFolder(interactive = true) {
  if (!vscode.workspace.isTrusted) throw new Error("Rendi attendibile il workspace prima di associarlo al progetto.");
  const folders = hostFolders();
  if (!folders.length) throw new Error("Apri una cartella in questa finestra di VS Code prima di associarla.");
  const chosen = !interactive || folders.length === 1 ? currentEditorFolder(folders) : activeEditorFolder(folders) ?? (await vscode.window.showQuickPick(folders.map((folder) => ({
    label: folder.name,
    description: folder.uri.fsPath,
    folder
  })), { title: "YED1Z \xB7 Cartella dell\u2019editor" }))?.folder;
  if (!chosen) return;
  const canonical = await (0, import_promises.realpath)(chosen.uri.fsPath);
  if (!(await (0, import_promises.stat)(canonical)).isDirectory()) throw new Error("La cartella dell\u2019editor non \xE8 disponibile.");
  return { path: canonical, machineIdentity: await editorMachineIdentity() };
}
async function pickEditorWorkspaceFolder(expectedCurrent) {
  if (!runsOnEditorHost()) throw new Error("Apri YED1Z nell\u2019host remoto di questa finestra di VS Code.");
  const remote = !!vscode.env.remoteName;
  const current = currentEditorFolder()?.uri;
  if (expectedCurrent !== void 0) {
    if (!current || current.fsPath !== expectedCurrent)
      throw new Error("La cartella aperta in VS Code \xE8 cambiata. Sceglila di nuovo.");
    return current;
  }
  const [picked] = await vscode.window.showOpenDialog({
    title: remote ? "YED1Z \xB7 Cartella sul server di VS Code" : "YED1Z \xB7 Cartella su questo computer",
    openLabel: "Usa questa cartella",
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    defaultUri: current ?? (remote ? void 0 : vscode.Uri.file((0, import_node_os.homedir)()))
  }) ?? [];
  if (!picked) return;
  const onHost = picked.scheme === "file" ? current?.scheme !== "vscode-remote" : remote && picked.scheme === "vscode-remote" && !!picked.authority && (current?.scheme !== "vscode-remote" || picked.authority === current.authority);
  if (!onHost)
    throw new Error("Scegli una cartella del computer che ospita questa finestra di VS Code.");
  return picked;
}
async function editorMachineIdentity() {
  let identity;
  try {
    identity = (await (0, import_promises.readFile)("/etc/machine-id", "utf8")).trim();
  } catch {
    throw new Error("Questo host non espone un\u2019identit\xE0 macchina verificabile. Usa Remote SSH sul server del progetto oppure il selettore cartelle del gateway.");
  }
  if (!/^[a-f0-9]{32}$/i.test(identity)) throw new Error("Identit\xE0 macchina non valida: associazione automatica non disponibile.");
  return "machine-sha256:" + (0, import_node_crypto2.createHash)("sha256").update("yed1z-machine-v1\0" + identity.toLowerCase()).digest("hex");
}
async function openFolder(uri) {
  const folders = vscode.workspace.workspaceFolders;
  const current = folders?.length === 1 ? folders[0]?.uri : void 0;
  if (current?.scheme === uri.scheme && current.authority === uri.authority && current.path.replace(/\/+$/u, "") === uri.path.replace(/\/+$/u, "")) return "unchanged";
  const opened = await vscode.commands.executeCommand("vscode.openFolder", uri, { forceReuseWindow: true });
  return opened === false ? "cancelled" : "requested";
}
async function openVerifiedProjectFolder(directory) {
  if (!runsOnEditorHost()) throw new Error("Apri YED1Z nell\u2019host remoto di questa finestra di VS Code.");
  const canonical = await (0, import_promises.realpath)(directory);
  if (canonical !== directory || !(await (0, import_promises.stat)(canonical)).isDirectory()) throw new Error("La cartella del progetto \xE8 cambiata. Riapri la destinazione dalla chat.");
  const remote = vscode.workspace.workspaceFolders?.find((folder) => folder.uri.scheme === "vscode-remote")?.uri;
  return openFolder(remote ? remote.with({ path: canonical, query: "", fragment: "" }) : vscode.Uri.file(canonical));
}
async function chooseEditorFolder() {
  const chosen = await pickEditorWorkspaceFolder();
  if (!chosen) return "cancelled";
  return openFolder(chosen);
}
function supportsLocalProjectFolders() {
  return !vscode.env.remoteName && !!vscode.UIKind && vscode.env.uiKind === vscode.UIKind.Desktop;
}
async function chooseLocalProjectFolder(create, scope) {
  const [picked] = await vscode.window.showOpenDialog({
    title: create ? "YED1Z \xB7 Dove creare la cartella?" : "YED1Z \xB7 Cartella di lavoro su questo PC",
    openLabel: create ? "Scegli cartella superiore" : "Usa questa cartella",
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    defaultUri: scope ? vscode.Uri.file(scope.root) : vscode.workspace.workspaceFolders?.find((folder) => folder.uri.scheme === "file")?.uri ?? vscode.Uri.file((0, import_node_os.homedir)())
  }) ?? [];
  if (!picked) return;
  if (picked.scheme !== "file" || picked.authority) throw new Error("Scegli una cartella di questo computer.");
  await scope?.validate(picked.fsPath);
  if (scope && !create) return picked.fsPath;
  const parent = await (0, import_promises.realpath)(picked.fsPath);
  const before = await (0, import_promises.stat)(parent);
  if (!before.isDirectory()) throw new Error("Scegli una cartella di questo computer.");
  if (!create) return parent;
  const name = await vscode.window.showInputBox({
    title: "YED1Z \xB7 Nuova cartella",
    prompt: parent,
    ignoreFocusOut: true,
    validateInput: (value2) => validFolderName(value2) ? void 0 : "Inserisci un nome, senza percorso."
  });
  if (name === void 0) return;
  if (!validFolderName(name)) throw new Error("Nome cartella non valido.");
  const current = await (0, import_promises.stat)(parent);
  if (await (0, import_promises.realpath)(parent) !== parent || before.dev !== current.dev || before.ino !== current.ino)
    throw new Error("La cartella superiore \xE8 cambiata. Sceglila di nuovo.");
  await scope?.validate(parent, name);
  const directory = import_node_path.default.join(parent, name);
  await (0, import_promises.mkdir)(directory, { mode: 448 });
  return scope ? directory : await (0, import_promises.realpath)(directory);
}
async function openLocalProjectFolder(directory) {
  const canonical = await (0, import_promises.realpath)(directory);
  if (canonical !== directory || !(await (0, import_promises.stat)(canonical)).isDirectory()) throw new Error("La cartella salvata \xE8 cambiata. Sceglila di nuovo.");
  const uri = vscode.Uri.file(canonical), folders = vscode.workspace.workspaceFolders ?? [];
  if (!folders.length) {
    await openFolder(uri);
    return;
  }
  if (!folders.some((folder) => folder.uri.toString() === uri.toString()) && !vscode.workspace.updateWorkspaceFolders(folders.length, 0, { uri }))
    throw new Error("Non \xE8 stato possibile aggiungere la cartella all\u2019Explorer.");
  await vscode.commands.executeCommand("workbench.view.explorer");
}
async function importSshConfig() {
  if (!vscode.workspace.isTrusted) throw new Error("Rendi attendibile il workspace prima di importare una configurazione SSH.");
  const files = await vscode.window.showOpenDialog({ title: "YED1Z \xB7 Importa alias SSH (solo config, nessuna chiave)", canSelectMany: false, canSelectFiles: true, canSelectFolders: false });
  if (!files?.length) return;
  const bytes = await vscode.workspace.fs.readFile(files[0]);
  if (bytes.length > 128e3) throw new Error("Il file SSH config supera 128 KB.");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (text.includes("\0") || /-----BEGIN .*PRIVATE KEY-----/.test(text)) throw new Error("Seleziona il file config SSH, non una chiave privata.");
  const preview = previewSshImport(text), lines = [];
  for (const warning of preview.diagnostics) lines.push("# " + warning);
  if (preview.diagnostics.some((message) => message.startsWith("Include "))) lines.push("Include OMITTED_BY_YED1Z");
  for (const alias of preview.aliases) {
    lines.push("Host " + alias.alias);
    if (alias.hostname) lines.push("  HostName " + alias.hostname);
    if (alias.username) lines.push("  User " + alias.username);
    if (alias.port) lines.push("  Port " + alias.port);
    if (alias.identityConfigured) lines.push("  IdentityFile CONFIGURED_ON_ORIGINAL_HOST");
    if (alias.proxyJump) lines.push("  ProxyJump " + alias.proxyJump);
    for (const warning of alias.diagnostics) lines.push("  # " + warning);
    if (!alias.supported) lines.push("  ProxyCommand OMITTED_BY_YED1Z");
  }
  return lines.join("\n") + "\n";
}

// vscode/src/ide-handoff.ts
var vscode2 = __toESM(require("vscode"), 1);
var surfaces = Object.freeze({
  explorer: "workbench.view.explorer",
  sourceControl: "workbench.view.scm",
  remoteExplorer: "workbench.view.remote"
});
var IdeHandoffError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
  code;
};
async function ideSurfaces() {
  let commands4;
  try {
    commands4 = new Set(await vscode2.commands.getCommands(true));
  } catch {
    throw new IdeHandoffError("editor_unavailable", "Impossibile verificare le viste disponibili in questa finestra di VS Code.");
  }
  return Object.keys(surfaces).map((surface) => commands4.has(surfaces[surface]) ? { surface, available: true } : { surface, available: false, reason: "command-unavailable" });
}
async function openIdeSurface(value2) {
  if (typeof value2 !== "string" || !Object.hasOwn(surfaces, value2)) {
    throw new IdeHandoffError("invalid_editor_surface", "Vista dell\u2019editor non consentita.");
  }
  const surface = value2;
  if (!(await ideSurfaces()).find((item) => item.surface === surface)?.available) {
    throw new IdeHandoffError("editor_surface_unavailable", surface === "remoteExplorer" ? "Remote Explorer non \xE8 disponibile in questa finestra. Verifica l\u2019installazione e l\u2019attivazione dell\u2019estensione Remote Development in VS Code." : "Questa vista non \xE8 disponibile nella finestra corrente di VS Code.");
  }
  try {
    await vscode2.commands.executeCommand(surfaces[surface]);
  } catch {
    throw new IdeHandoffError("editor_surface_unavailable", "La vista non \xE8 pi\xF9 disponibile nella finestra corrente di VS Code.");
  }
}
function controlRoomUrl(endpoint2, value2) {
  if (!value2 || typeof value2 !== "object" || Array.isArray(value2)) throw new IdeHandoffError("invalid_portal_link", "Destinazione Control Room non valida.");
  const context = value2;
  if (Object.keys(context).some((key) => key !== "view" && key !== "projectId") || !["workspace", "servers", "control"].includes(String(context.view)) || typeof context.view !== "string" || context.projectId !== void 0 && (typeof context.projectId !== "string" || !/^[a-zA-Z0-9_-]{1,200}$/.test(context.projectId))) {
    throw new IdeHandoffError("invalid_portal_link", "Destinazione Control Room non valida.");
  }
  const link = context;
  const fragment = new URLSearchParams({ view: link.view, ...link.projectId ? { project: link.projectId } : {} });
  return `${gatewayUrl(endpoint2)}/control#${fragment}`;
}
async function openControlRoom(endpoint2, context) {
  const url = controlRoomUrl(endpoint2, context);
  try {
    if (!await vscode2.env.openExternal(vscode2.Uri.parse(url))) throw new Error();
  } catch {
    throw new IdeHandoffError("portal_unavailable", "Impossibile aprire Control Room nel browser.");
  }
}

// vscode/src/personal-cli.ts
var vscode3 = __toESM(require("vscode"), 1);
var import_node_child_process = require("node:child_process");
var import_promises2 = require("node:fs/promises");
var import_node_fs = require("node:fs");
var import_node_os2 = require("node:os");
var import_node_path2 = __toESM(require("node:path"), 1);
var import_node_util = require("node:util");

// src/shared/team-models.ts
var claudeSubscriptionModels = [
  { id: "opus", familyLabel: "Claude Opus", version: "5.5" },
  { id: "sonnet", familyLabel: "Claude Sonnet", version: "5.5" },
  { id: "haiku", familyLabel: "Claude Haiku", version: "5.5" }
].map(({ id, familyLabel, version }) => ({
  id,
  familyLabel,
  label: familyLabel + " " + version,
  upstreamId: "claude-" + id + "-" + version.replaceAll(".", "-")
}));
function claudeModelVersion(model) {
  return claudeSubscriptionModels.find((item) => item.id === model);
}

// vscode/src/personal-cli.ts
var exec = (0, import_node_util.promisify)(import_node_child_process.execFile);
var claudeOverrides = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_BASE_URL",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "CLAUDE_CODE_USE_FOUNDRY"
];
var codexOverrides = ["OPENAI_API_KEY", "CODEX_API_KEY", "OPENAI_BASE_URL"];
var codexConfig = ["-c", 'forced_login_method="chatgpt"', "-c", 'model_provider="openai"'];
var runInTerminal = `
const { spawn } = require('node:child_process');
const [executable, model, options] = process.argv.slice(1);
const { overrides, args } = JSON.parse(options);
const denied = new Set(overrides);
const env = Object.fromEntries(Object.entries(process.env)
    .filter(([name]) => !denied.has(name.toUpperCase())));
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(executable, [...args, ...(model ? ['--model', model] : [])], { stdio: 'inherit', env });
child.on('error', () => { console.error('Unable to start the CLI.'); process.exitCode = 1; });
child.on('exit', (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });
`;
async function findCli(cli, name) {
  const executable = process.platform === "win32" ? `${cli}.exe` : cli;
  const directories = [...(process.env.PATH ?? "").split(import_node_path2.default.delimiter), import_node_path2.default.join((0, import_node_os2.homedir)(), ".local", "bin")];
  for (const directory of new Set(directories.filter((entry) => import_node_path2.default.isAbsolute(entry)))) {
    const candidate = import_node_path2.default.join(directory, executable);
    try {
      await (0, import_promises2.access)(candidate, import_node_fs.constants.X_OK);
      if ((await (0, import_promises2.stat)(candidate)).isFile()) return candidate;
    } catch {
    }
  }
  throw new Error(`Installa ${name} sulla macchina collegata a VS Code e riprova.`);
}
function personalEnvironment(overrides) {
  const env6 = { ...process.env };
  for (const key of Object.keys(env6)) if (overrides.includes(key.toUpperCase())) delete env6[key];
  return env6;
}
async function claudeLoginStatus(executable, cwd, env6) {
  const result2 = await exec(
    executable,
    ["auth", "status", "--json"],
    { cwd, env: { ...env6, NO_COLOR: "1" }, timeout: 8e3, maxBuffer: 64 * 1024 }
  ).catch((error) => ({ stdout: error?.stdout ?? "", failed: true }));
  try {
    const status = JSON.parse(result2.stdout);
    if (status.loggedIn === false) return "sign-in-required";
    if (status.loggedIn === true && (status.authMethod !== "claude.ai" || status.apiProvider !== "firstParty")) return "sign-in-required";
    if (status.loggedIn === true && !("failed" in result2)) return "signed-in";
  } catch {
  }
  return "unknown";
}
async function claudeHostStatus() {
  if (!vscode3.workspace.isTrusted) return "workspace-untrusted";
  let executable;
  try {
    executable = await findCli("claude", "Claude Code");
  } catch {
    return "not-installed";
  }
  return claudeLoginStatus(executable, (0, import_node_os2.homedir)(), personalEnvironment(claudeOverrides));
}
async function openClaudeSignIn() {
  if (!vscode3.workspace.isTrusted) throw new Error("Rendi attendibile la cartella in VS Code per accedere a Claude Code.");
  const executable = await findCli("claude", "Claude Code");
  showPersonalTerminal("Claude Code \xB7 Accesso", (0, import_node_os2.homedir)(), executable, claudeOverrides, ["auth", "login", "--claudeai"]);
}
async function openPersonalCli(cli, modelId, remoteControl = false) {
  const claude = cli === "claude";
  const name = claude ? "Claude Code" : "Codex";
  const model = claude ? typeof modelId === "string" ? claudeModelVersion(modelId)?.upstreamId : void 0 : typeof modelId === "string" && /^[a-z0-9][a-z0-9._-]{0,119}$/u.test(modelId) ? modelId : void 0;
  if (modelId !== void 0 && !model) throw new Error(`Modello ${name} non valido.`);
  if (!vscode3.workspace.isTrusted) throw new Error(`Rendi attendibile la cartella in VS Code per aprire ${name}.`);
  const folders = (vscode3.workspace.workspaceFolders ?? []).filter((folder2) => ["file", "vscode-remote"].includes(folder2.uri.scheme));
  const active = vscode3.window.activeTextEditor?.document.uri;
  const activeFolder = active && vscode3.workspace.getWorkspaceFolder(active);
  const folder = folders.find((entry) => entry === activeFolder) ?? folders[0];
  if (!folder && vscode3.workspace.workspaceFolders?.length) throw new Error("Apri una cartella della macchina collegata a VS Code.");
  const cwd = await (0, import_promises2.realpath)(folder?.uri.fsPath ?? (0, import_node_os2.homedir)());
  if (!(await (0, import_promises2.stat)(cwd)).isDirectory()) throw new Error("La cartella di VS Code non \xE8 disponibile.");
  const executable = await findCli(cli, name);
  const overrides = claude ? claudeOverrides : codexOverrides;
  const args = claude ? remoteControl ? ["--remote-control"] : [] : codexConfig;
  const env6 = personalEnvironment(overrides);
  let subscription = false;
  if (claude) subscription = await claudeLoginStatus(executable, cwd, env6) === "signed-in";
  else try {
    const { stdout, stderr } = await exec(
      executable,
      [...args, "login", "status"],
      { cwd, env: { ...env6, NO_COLOR: "1" }, timeout: 8e3, maxBuffer: 64 * 1024 }
    );
    subscription = [stdout.trim(), stderr.trim()].includes("Logged in using ChatGPT");
  } catch {
  }
  if (!subscription) throw new Error(`Accedi con il tuo abbonamento su questa macchina usando ${claude ? "claude auth login" : "codex login"}, poi riprova.`);
  const launch2 = remoteControl ? "Avvia Controllo remoto" : `Apri ${name}`;
  const billing = claude ? "Uso incluso: mantieni disattivato l\u2019utilizzo extra nel tuo account Claude." : "Quote, crediti e ricarica seguono le impostazioni del profilo ChatGPT attivo in questo terminale.";
  const remoteDetail = remoteControl ? "Claude Code resta in esecuzione qui. Per continuare nel browser, apri il collegamento claude.ai mostrato nel terminale." : void 0;
  if (await vscode3.window.showInformationMessage(remoteControl ? "Avviare Claude Code con Controllo remoto?" : `Aprire ${name} con la tua sessione personale?`, {
    modal: true,
    detail: [[model, (0, import_node_os2.hostname)(), cwd].filter(Boolean).join(" \xB7 "), remoteDetail, billing].filter(Boolean).join("\n\n")
  }, launch2) !== launch2) return false;
  showPersonalTerminal(remoteControl ? "Claude Code \xB7 Controllo remoto" : `${name} \xB7 Abbonamento`, folder?.uri ?? cwd, executable, overrides, args, model);
  return true;
}
function showPersonalTerminal(name, cwd, executable, overrides, args, model = "") {
  const terminal = vscode3.window.createTerminal({
    name,
    cwd,
    shellPath: process.execPath,
    shellArgs: ["-e", runInTerminal, "--", executable, model, JSON.stringify({ overrides, args })],
    strictEnv: true,
    isTransient: true,
    env: { ...personalEnvironment(overrides), ELECTRON_RUN_AS_NODE: "1", TERM: "xterm-256color", COLORTERM: "truecolor" }
  });
  terminal.show();
}

// vscode/src/editor-session.ts
var import_node_crypto10 = require("node:crypto");
var import_promises17 = require("node:fs/promises");
var import_node_os11 = require("node:os");
var import_node_path16 = require("node:path");
var import_promises18 = require("node:timers/promises");
var vscode4 = __toESM(require("vscode"), 1);

// src/editor-workspace-protocol.ts
var operations = /* @__PURE__ */ new Set(["browse-directory", "search-workbench-text", "read", "read-output", "inspect-workbench-entry", "inspect-terminal", "scan-workbench", "process", "create-directory", "write", "trash-workbench-entry"]);
function editorOperation(operation) {
  return operations.has(operation.kind);
}
var EDITOR_NATIVE_CONSENT_MS = 12e4;

// src/execution/editor-files.ts
var import_promises16 = require("node:fs/promises");
var import_node_os10 = require("node:os");
var import_node_path15 = __toESM(require("node:path"), 1);

// src/execution/write-patch.ts
function changedRanges(old, next) {
  const positions = (lines) => {
    const unique = /* @__PURE__ */ new Map();
    for (let i = 0; i < lines.length; i++) unique.set(lines[i], unique.has(lines[i]) ? -1 : i);
    return unique;
  };
  const previous = positions(old), current = positions(next);
  const anchors = [], tails = [];
  for (const [line, from] of previous) {
    const to = current.get(line);
    if (from < 0 || to === void 0 || to < 0) continue;
    let low = 0, high = tails.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (anchors[tails[middle]].to < to) low = middle + 1;
      else high = middle;
    }
    anchors.push({ from, to, parent: tails[low - 1] ?? -1 });
    tails[low] = anchors.length - 1;
  }
  const ordered = [];
  for (let index = tails.at(-1) ?? -1; index >= 0; index = anchors[index].parent) ordered.push(anchors[index]);
  ordered.reverse();
  const changes = [];
  let left = 0, right = 0;
  for (const { from, to } of [...ordered, { from: old.length, to: next.length }]) {
    let oldEnd = from, newEnd = to;
    while (left < oldEnd && right < newEnd && old[left] === next[right]) {
      left++;
      right++;
    }
    while (left < oldEnd && right < newEnd && old[oldEnd - 1] === next[newEnd - 1]) {
      oldEnd--;
      newEnd--;
    }
    if (left < oldEnd || right < newEnd) changes.push({ oldStart: left, oldEnd, newStart: right, newEnd });
    left = from + 1;
    right = to + 1;
  }
  return changes;
}
function writePatch(path18, before, after) {
  const lines = (text) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const old = lines(before ?? ""), next = lines(after ?? ""), changes = changedRanges(old, next);
  const name = (prefix) => /[\s"\\]/.test(path18) ? JSON.stringify(prefix + path18) : prefix + path18;
  let patch = `--- ${before === void 0 ? "/dev/null" : name("a/")}
+++ ${after === void 0 ? "/dev/null" : name("b/")}
`;
  let truncated = false;
  const append = (value2) => {
    if (patch.length + value2.length > 16384) truncated = true;
    else patch += value2;
  };
  const add = (prefix, rows, start, end) => {
    for (let i = start; i < end && !truncated; i++) {
      const line = rows[i];
      append(prefix + line + (line.endsWith("\n") ? "" : "\n\\ No newline at end of file\n"));
    }
  };
  const range = (start, end) => `${start === end ? start : start + 1},${end - start}`;
  for (let i = 0; i < changes.length && !truncated; ) {
    const first = changes[i];
    let stop = i + 1;
    while (stop < changes.length && changes[stop].oldStart - changes[stop - 1].oldEnd <= 6) stop++;
    const last = changes[stop - 1];
    const oldStart = Math.max(0, first.oldStart - 3), newStart = Math.max(0, first.newStart - 3);
    const oldEnd = Math.min(old.length, last.oldEnd + 3), newEnd = Math.min(next.length, last.newEnd + 3);
    append(`@@ -${range(oldStart, oldEnd)} +${range(newStart, newEnd)} @@
`);
    let cursor = oldStart;
    for (; i < stop; i++) {
      const change = changes[i];
      add(" ", old, cursor, change.oldStart);
      add("-", old, change.oldStart, change.oldEnd);
      add("+", next, change.newStart, change.newEnd);
      cursor = change.oldEnd;
    }
    add(" ", old, cursor, oldEnd);
  }
  return { text: patch, truncated, path: path18 };
}

// src/execution/workspace.ts
var import_node_path3 = __toESM(require("node:path"), 1);

// src/output-file.ts
var MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
var MAX_DELIVERY_BYTES = 16 * 1024 * 1024;

// src/execution/workspace.ts
var import_node_fs2 = require("node:fs");
var import_node_crypto3 = require("node:crypto");
var import_promises3 = require("node:fs/promises");
var MAX_FILE_BYTES = 5e5;
var WORKTREE_DIRECTORY = "yed1z-worktrees";
var WORKBENCH_TRASH = ".yed1z-trash";
var EXCLUDED = /* @__PURE__ */ new Set([".git", "node_modules", ".venv", "venv", ".next", "dist", "build", ".ssh", ".aws", ".azure", ".gnupg", ".cloudflared", ".codex", WORKBENCH_TRASH, WORKTREE_DIRECTORY]);
var sha256 = (value2) => (0, import_node_crypto3.createHash)("sha256").update(value2).digest("hex");
function protectedPath(relative) {
  return relative.split(/[\\/]/).some((part) => EXCLUDED.has(part) || /^\.env(?:\.|$)/i.test(part) && !/^\.env\.(?:example|sample|template)$/i.test(part) || /^api_keys\.json(?:\.|$)/i.test(part) && !/^api_keys\.json\.(?:example|sample|template)$/i.test(part) || /^(?:id_rsa|id_ed25519|credentials|auth\.json|secrets?\.(?:json|ya?ml|toml))$/i.test(part) || /\.(?:pem|p12|pfx|key)$/i.test(part));
}
function relativePath(value2, label = "path") {
  if (typeof value2 !== "string" || !value2 || value2.length > 4096 || value2.includes("\0") || import_node_path3.default.isAbsolute(value2) || value2.includes("\\") || value2.split("/").includes("..") || protectedPath(value2)) {
    throw new Error(`Invalid ${label}: it must stay inside the configured workspace and cannot include protected credentials.`);
  }
  return value2;
}
async function workspaceRoot(configuredRoot, workspace5 = ".") {
  if (!import_node_path3.default.isAbsolute(configuredRoot)) throw new Error("The operator must configure an absolute workspace root.");
  const root = await (0, import_promises3.realpath)(configuredRoot), target = import_node_path3.default.resolve(root, workspace5);
  if (/(?:^|\/)\.git\/yed1z-worktrees\/run_[a-f0-9]{32}$/u.test(workspace5)) {
    if (import_node_path3.default.isAbsolute(workspace5) || workspace5.includes("\\") || workspace5.split("/").includes("..") || !target.startsWith(root.endsWith(import_node_path3.default.sep) ? root : root + import_node_path3.default.sep)) throw new Error("Managed worktree is outside the configured root.");
    if (await (0, import_promises3.realpath)(target) !== target) throw new Error("Managed worktree must not use a symlink.");
  } else {
    relativePath(workspace5, "workspace");
    const check = new Workspace(root, new AbortController().signal);
    await check.resolve(workspace5);
  }
  if (!(await (0, import_promises3.lstat)(target)).isDirectory()) throw new Error("Configured workspace is not a directory.");
  return target;
}
var Workspace = class {
  root;
  signal;
  constructor(root, signal) {
    this.root = root;
    this.signal = signal;
  }
  async resolve(relative, missing = false) {
    this.signal.throwIfAborted();
    relativePath(relative);
    const root = await (0, import_promises3.realpath)(this.root), target = import_node_path3.default.resolve(root, relative);
    if (target !== root && !target.startsWith(root.endsWith(import_node_path3.default.sep) ? root : root + import_node_path3.default.sep)) throw new Error("Path escapes the workspace.");
    let cursor = root;
    for (const part of import_node_path3.default.relative(root, target).split(import_node_path3.default.sep).filter(Boolean)) {
      cursor = import_node_path3.default.join(cursor, part);
      try {
        if ((await (0, import_promises3.lstat)(cursor)).isSymbolicLink()) throw new Error("Symlinks are not allowed in workspace tools.");
      } catch (error) {
        if (missing && error.code === "ENOENT") break;
        throw error;
      }
    }
    return target;
  }
  async readOutput(relative) {
    return this.readBytes(relative, MAX_OUTPUT_BYTES, "8 MiB");
  }
  /** One byte reader for context, patches and delivery: same identity boundary,
   * different explicit size ceilings. Validate before allocating or decoding. */
  async readBytes(relative, maximum, limit) {
    const target = await this.resolve(relative);
    const handle = await (0, import_promises3.open)(target, import_node_fs2.constants.O_RDONLY | import_node_fs2.constants.O_NONBLOCK | (import_node_fs2.constants.O_NOFOLLOW ?? 0));
    try {
      const stat3 = await handle.stat();
      if (!stat3.isFile() || stat3.nlink !== 1 || stat3.size > maximum) throw new Error(`Expected a regular file up to ${limit}; hard-linked files (hard links) are not allowed.`);
      const bytes = Buffer.alloc(stat3.size);
      let offset = 0;
      while (offset < bytes.length) {
        this.signal.throwIfAborted();
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
        if (!bytesRead) throw new Error("File changed during delivery.");
        offset += bytesRead;
      }
      const after = await (0, import_promises3.lstat)(await this.resolve(relative));
      if (after.dev !== stat3.dev || after.ino !== stat3.ino || after.size !== stat3.size || after.ctimeMs !== stat3.ctimeMs || after.nlink !== 1) throw new Error("File changed during delivery.");
      return bytes;
    } finally {
      await handle.close();
    }
  }
  async read(relative) {
    const bytes = await this.readBytes(relative, MAX_FILE_BYTES, "500 KB");
    if (bytes.includes(0)) throw new Error("Binary files are not text context.");
    try {
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      throw new Error("Workspace text must be valid UTF-8.");
    }
  }
  async list(directory = ".", exclude = protectedPath) {
    const start = await this.resolve(directory), files = [];
    let directories = 0, truncated = false;
    const visit = async (folder, depth) => {
      this.signal.throwIfAborted();
      if (depth > 12 || directories++ >= 2e3 || files.length >= 500) {
        truncated = true;
        return;
      }
      for (const entry of (await (0, import_promises3.readdir)(folder, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
        if (files.length >= 500) {
          truncated = true;
          break;
        }
        const absolute = import_node_path3.default.join(folder, entry.name), relative = import_node_path3.default.relative(this.root, absolute).split(import_node_path3.default.sep).join("/");
        if (entry.isSymbolicLink() || exclude(relative)) continue;
        if (entry.isDirectory() && !entry.name.startsWith(".")) await visit(absolute, depth + 1);
        else if (entry.isFile()) files.push(relative);
      }
    };
    await visit(start, 0);
    return { files, truncated };
  }
  async write(relative, after, expectedBefore) {
    if (typeof after !== "string" || after.includes("\0") || Buffer.byteLength(after) > MAX_FILE_BYTES) throw new Error("Invalid text content or file too large.");
    const target = await this.resolve(relative, true);
    let before;
    try {
      before = await this.read(relative);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (before !== expectedBefore) throw new Error("File changed during approval. Read it again before writing.");
    await (0, import_promises3.mkdir)(import_node_path3.default.dirname(target), { recursive: true });
    await this.resolve(relative, true);
    const flags = import_node_fs2.constants.O_RDWR | (import_node_fs2.constants.O_NOFOLLOW ?? 0) | (before === void 0 ? import_node_fs2.constants.O_CREAT | import_node_fs2.constants.O_EXCL : 0);
    const handle = await (0, import_promises3.open)(target, flags, 384);
    try {
      const stat3 = await handle.stat();
      if (!stat3.isFile() || stat3.nlink > 1) throw new Error("Writing non-regular or hard-linked files is not allowed.");
      if (before !== void 0 && (stat3.size > MAX_FILE_BYTES || await handle.readFile("utf8") !== before)) throw new Error("File changed before the write.");
      const bytes = Buffer.from(after);
      let offset = 0;
      while (offset < bytes.length) {
        this.signal.throwIfAborted();
        const written = await handle.write(bytes, offset, bytes.length - offset, offset);
        if (!written.bytesWritten) throw new Error("Incomplete write.");
        offset += written.bytesWritten;
      }
      await handle.truncate(bytes.length);
      await handle.sync();
    } finally {
      await handle.close();
    }
  }
};
async function workspaceDigest(workspace5, files, options = {}) {
  const exclude = options.exclude ?? protectedPath;
  const manifest = (0, import_node_crypto3.createHash)("sha256");
  let entries = 0;
  let bytes = 0;
  async function visit(directory, depth) {
    workspace5.signal.throwIfAborted();
    if (depth > 64) throw new Error("Workspace exceeds the verification snapshot depth limit.");
    await workspace5.resolve(import_node_path3.default.relative(workspace5.root, directory).split(import_node_path3.default.sep).join("/") || ".");
    const children = (await (0, import_promises3.readdir)(directory)).sort();
    for (const name of children) {
      const absolute = import_node_path3.default.join(directory, name);
      const relative = import_node_path3.default.relative(workspace5.root, absolute).split(import_node_path3.default.sep).join("/");
      if (exclude(relative)) continue;
      workspace5.signal.throwIfAborted();
      if (++entries > 3e4) throw new Error("Workspace exceeds the verification snapshot entry limit.");
      const info = await (0, import_promises3.lstat)(absolute);
      if (info.isDirectory()) {
        manifest.update(JSON.stringify(["directory", relative, info.mode & 511]));
        await visit(absolute, depth + 1);
        continue;
      }
      if (info.isSymbolicLink()) {
        manifest.update(JSON.stringify(["symlink", relative, await (0, import_promises3.readlink)(absolute)]));
        continue;
      }
      if (!info.isFile()) throw new Error("Workspace contains an unsupported entry for a verification snapshot.");
      bytes += info.size;
      if (bytes > 512 * 1024 * 1024) throw new Error("Workspace exceeds the verification snapshot byte limit.");
      const file = await (0, import_promises3.open)(absolute, import_node_fs2.constants.O_RDONLY | (import_node_fs2.constants.O_NOFOLLOW ?? 0));
      try {
        const opened = await file.stat();
        if (!opened.isFile() || opened.ino !== info.ino || opened.dev !== info.dev) throw new Error("Workspace entry changed during verification.");
        const content = (0, import_node_crypto3.createHash)("sha256");
        const preview = opened.nlink === 1 && options.canRememberText?.(relative, info.size) ? [] : void 0;
        if (info.size > 0) {
          const stream = file.createReadStream({ autoClose: false, signal: workspace5.signal, end: info.size - 1 });
          for await (const chunk of stream) {
            content.update(chunk);
            preview?.push(chunk);
          }
        }
        const after = await (0, import_promises3.lstat)(absolute);
        if (after.ino !== info.ino || after.size !== info.size || after.mtimeMs !== info.mtimeMs || after.mode !== info.mode) {
          throw new Error("Workspace changed while creating the verification snapshot. Retry the check.");
        }
        const digest2 = content.digest("hex");
        files?.set(relative, digest2);
        if (preview) options.rememberText?.(relative, Buffer.concat(preview));
        manifest.update(JSON.stringify(["file", relative, info.mode & 511, digest2]));
      } finally {
        await file.close();
      }
    }
  }
  await visit(workspace5.root, 0);
  return manifest.digest("hex");
}

// src/execution/workbench-fs.ts
var import_node_path4 = __toESM(require("node:path"), 1);
var import_node_os3 = __toESM(require("node:os"), 1);
var import_promises4 = require("node:fs/promises");
async function machineFingerprint() {
  const value2 = (await (0, import_promises4.readFile)("/etc/machine-id", "utf8")).trim();
  assert(/^[a-f0-9]{32}$/iu.test(value2), 503, "MACHINE_IDENTITY", "Identit\xE0 fisica del server non disponibile.");
  return "machine-sha256:" + sha256("yed1z-machine-v1\0" + value2.toLowerCase());
}
function workbenchProtectedPath(value2) {
  return protectedPath(value2.toLowerCase()) || value2.split(/[\\/]/u).some((part) => [".local", ".config", ".cache", ".gemini", ".antigravity", ".vscode-server", ".npm", ".docker", ".kube", ".copilot", ".claude", ".codeium", ".cursor", ".cursor-server", ".continue", ".aws", ".azure"].includes(part.toLowerCase()) || /^\.(?:antigravity|vscode-server|cursor|windsurf)(?:[-].*)?$/iu.test(part) || /^(?:\.netrc|\.npmrc|\.pypirc|\.git-credentials|\.bash_history|\.zsh_history|\.python_history|master\.key|control\.sqlite(?:-wal|-shm)?)$/iu.test(part));
}
function isWorkbenchRead(kind) {
  return ["browse-directory", "attest-workspace", "inspect-file", "scan-workbench", "inspect-workbench-entry"].includes(kind);
}
function directoryIdentity(entry) {
  return sha256(JSON.stringify([entry.dev, entry.ino, entry.birthtimeMs]));
}
async function entryIdentity(workspace5, relative) {
  const absolute = await workspace5.resolve(relative);
  assert(absolute !== workspace5.root && !workbenchProtectedPath(relative), 403, "PROTECTED_PATH", "Seleziona un file o una sottocartella del progetto.");
  const s = await (0, import_promises4.lstat)(absolute);
  assert(!s.isSymbolicLink() && (s.isFile() || s.isDirectory()), 403, "PROTECTED_PATH", "Il percorso non \xE8 un file o una directory reale.");
  return { path: absolute, name: import_node_path4.default.basename(absolute), kind: s.isDirectory() ? "directory" : "file", identity: sha256(JSON.stringify([absolute, s.dev, s.ino, s.ctimeMs, s.mtimeMs, s.size])) };
}
async function executeWorkbenchTrash(request) {
  const { operation: op, operationId, signal } = request;
  assert(op.kind === "trash-workbench-entry" && operationId && /^trash_[a-f0-9]{32}$/u.test(operationId), 400, "RUNNER_REQUEST", "Identificativo cestino non valido.");
  const startedAt = (/* @__PURE__ */ new Date()).toISOString();
  const root = await workspaceRoot(request.target.workspaceRoot, request.workspace);
  assert(!workbenchProtectedPath(root), 403, "PROTECTED_PATH", "La root contiene dati riservati.");
  const workspace5 = new Workspace(root, signal);
  const item = await entryIdentity(workspace5, op.path);
  const journal = request.target.runnerStateDirectory;
  assert(!journal || !(journal === item.path || journal.startsWith(item.path + import_node_path4.default.sep) || item.path.startsWith(journal + import_node_path4.default.sep)), 403, "RUNNER_STATE_PROTECTED", "Il journal del nodo \xE8 protetto.");
  const unchanged = () => ({ ok: false, output: "Il file \xE8 cambiato. Riapri la conferma.", evidence: [] });
  if (item.identity !== op.identity) return unchanged();
  const approved = await request.approve({ kind: "write", title: "Sposta nel cestino", detail: item.path, targetId: request.target.id, workspace: request.workspace ?? ".", digest: item.identity });
  if (!approved) return { ok: false, denied: true, output: "Operazione annullata.", evidence: [] };
  await request.assertWritable?.();
  signal.throwIfAborted();
  if ((await entryIdentity(workspace5, op.path)).identity !== op.identity) return unchanged();
  const metadata = import_node_path4.default.join(root, ".git");
  const git4 = await (0, import_promises4.lstat)(metadata).catch(() => void 0);
  const trash = import_node_path4.default.join(git4?.isDirectory() && !git4.isSymbolicLink() && await (0, import_promises4.realpath)(metadata) === metadata ? metadata : root, WORKBENCH_TRASH);
  await (0, import_promises4.mkdir)(trash, { mode: 448 }).catch((error) => {
    if (error?.code !== "EEXIST") throw error;
  });
  const location = await (0, import_promises4.lstat)(trash);
  assert(location.isDirectory() && !location.isSymbolicLink() && await (0, import_promises4.realpath)(trash) === trash, 403, "PROTECTED_PATH", "Il cestino del progetto deve essere una directory reale.");
  const slot = import_node_path4.default.join(trash, operationId);
  await (0, import_promises4.mkdir)(slot, { mode: 448 });
  const destination = import_node_path4.default.join(slot, item.name);
  try {
    signal.throwIfAborted();
    await (0, import_promises4.rename)(item.path, destination);
  } catch (error) {
    await (0, import_promises4.rmdir)(slot).catch(() => {
    });
    throw error;
  }
  const data = { path: item.path, trashPath: destination };
  return { ok: true, output: "Spostato nel cestino.", data, evidence: [{ kind: op.kind, targetId: request.target.id, workspace: request.workspace ?? ".", operationId, startedAt, finishedAt: (/* @__PURE__ */ new Date()).toISOString() }] };
}
var scanIgnored = /* @__PURE__ */ new Set(["node_modules", "vendor", "dist", "build", "artifacts", "coverage", ".git", ".next", ".venv", "venv", "__pycache__"]);
function describeEntry(entry, full, relative) {
  const restriction = entry.isSymbolicLink() ? "symlink" : !entry.isDirectory() && !entry.isFile() ? "special" : workbenchProtectedPath(relative) ? "protected" : void 0;
  return { name: entry.name, path: full, kind: entry.isDirectory() ? "directory" : "file", ...restriction && { restriction } };
}
async function scan(workspace5, mode, reserved) {
  const repositories = "repositories" in mode && mode.repositories === true;
  const explorer = !repositories && "view" in mode && mode.view === "explorer";
  const query = "query" in mode && typeof mode.query === "string" ? mode.query.trim().toLocaleLowerCase() : "";
  assert(repositories || query.length >= 2 && query.length <= 120, 400, "FILE_QUERY", "Inserisci almeno due caratteri del nome.");
  const entries = [];
  const directories = [{ relative: ".", depth: 0 }];
  let visited = 0, examined = 0, truncated = false;
  for (const { relative, depth } of directories) {
    workspace5.signal.throwIfAborted();
    if (++visited > 600 || entries.length >= 100 || examined >= 12e3) {
      truncated = true;
      break;
    }
    const absolute = await workspace5.resolve(relative).catch(() => void 0);
    if (!absolute) {
      truncated = true;
      continue;
    }
    if (reserved(absolute)) continue;
    if (repositories) {
      const marker = await (0, import_promises4.lstat)(import_node_path4.default.join(absolute, ".git")).catch(() => void 0);
      if (marker && !marker.isSymbolicLink() && (marker.isDirectory() || marker.isFile())) {
        entries.push({ name: import_node_path4.default.basename(absolute), path: absolute, kind: "directory" });
      }
    }
    const stream = await (0, import_promises4.opendir)(absolute).catch(() => void 0);
    if (!stream) {
      truncated = true;
      continue;
    }
    for await (const entry of stream) {
      workspace5.signal.throwIfAborted();
      if (++examined > 12e3 || entries.length >= 100) {
        truncated = true;
        break;
      }
      const item = import_node_path4.default.posix.join(relative, entry.name), full = import_node_path4.default.join(absolute, entry.name);
      if (reserved(full)) continue;
      const child = describeEntry(entry, full, item);
      const matches = !repositories && entry.name.toLocaleLowerCase().includes(query);
      if (child.restriction) {
        if (explorer && matches) entries.push(child);
        continue;
      }
      if (scanIgnored.has(entry.name.toLowerCase())) {
        if (explorer && matches) entries.push(child);
        if (!repositories) truncated = true;
        continue;
      }
      if (matches) entries.push(child);
      if (entry.isDirectory()) {
        if (depth < 5 && directories.length <= 600) directories.push({ relative: item, depth: depth + 1 });
        else truncated = true;
      }
    }
  }
  return { rootPath: workspace5.root, entries: entries.sort((a, b) => a.path.localeCompare(b.path, "en")), truncated, coverageVerified: true };
}
async function executeWorkbenchRead(request) {
  try {
    return await readWorkbench(request);
  } catch (error) {
    if (error instanceof AppError) throw error;
    const code = error?.code;
    if (code === "ENOENT" || code === "ENOTDIR") throw new AppError(404, "PATH_NOT_FOUND", "La cartella o il file non esiste su questo server.");
    if (code === "EACCES" || code === "EPERM" || error instanceof Error && /^(Invalid |Path escapes|Symlinks are not allowed)/u.test(error.message)) throw new AppError(403, "PATH_BOUNDARY", "Percorso non consentito: controlla la root autorizzata, i permessi e i collegamenti simbolici.");
    if (error instanceof Error && /^(Binary files|Workspace text)/u.test(error.message)) throw new AppError(415, "FILE_ENCODING", "L\u2019anteprima richiede un file di testo UTF-8.");
    if (error instanceof Error && /^Expected a regular file/u.test(error.message)) throw new AppError(413, "FILE_LIMIT", "L\u2019anteprima supporta file regolari fino a 500 KB, senza hard link.");
    throw error;
  }
}
async function readWorkbench(request) {
  const startedAt = (/* @__PURE__ */ new Date()).toISOString(), operation = request.operation;
  assert(isWorkbenchRead(operation.kind), 400, "WORKBENCH_OPERATION", "Operazione di lettura sconosciuta.");
  await request.assertReadable?.();
  request.signal.throwIfAborted();
  const root = await workspaceRoot(request.target.workspaceRoot, request.workspace);
  assert(!workbenchProtectedPath(root), 403, "PROTECTED_PATH", "La root configurata contiene dati riservati.");
  const workspace5 = new Workspace(root, request.signal);
  const journal = request.target.runnerStateDirectory ? await (0, import_promises4.realpath)(request.target.runnerStateDirectory).catch(() => import_node_path4.default.resolve(request.target.runnerStateDirectory)) : void 0;
  const reserved = (absolute) => !!journal && (absolute === journal || absolute.startsWith(journal + import_node_path4.default.sep));
  const relative = ("path" in operation ? operation.path : void 0) || ".";
  assert(!workbenchProtectedPath(relative), 403, "PROTECTED_PATH", "Cartella o file riservato: non esposto nell\u2019explorer.");
  const resolved = await workspace5.resolve(relative);
  assert(!reserved(resolved), 403, "RUNNER_STATE_PROTECTED", "Il journal persistente del nodo non \xE8 esposto nell\u2019explorer.");
  let data;
  if (operation.kind === "scan-workbench") {
    data = await scan(new Workspace(resolved, request.signal), operation, reserved);
  } else if (operation.kind === "inspect-workbench-entry") {
    data = await entryIdentity(workspace5, relative);
  } else if (operation.kind === "inspect-file") {
    const content = await workspace5.read(relative);
    data = { path: resolved, content, sha256: sha256(content), bytes: Buffer.byteLength(content) };
  } else {
    const before = await (0, import_promises4.lstat)(resolved);
    assert(before.isDirectory() && !before.isSymbolicLink(), 400, "DIRECTORY", "Seleziona una directory reale.");
    if (operation.kind === "attest-workspace") {
      const rootPath = await (0, import_promises4.realpath)(request.target.workspaceRoot);
      const home = await (0, import_promises4.realpath)(process.platform === "win32" ? "C:\\Users" : import_node_os3.default.homedir()).catch(() => void 0);
      const homeRelative = home && import_node_path4.default.relative(rootPath, home);
      const homePath = home && homeRelative !== void 0 && homeRelative !== ".." && !homeRelative.startsWith(".." + import_node_path4.default.sep) && !import_node_path4.default.isAbsolute(homeRelative) ? home : void 0;
      data = {
        schema: "yed1z.workspace.v1",
        homePath,
        targetId: request.target.id,
        machineIdentity: await machineFingerprint(),
        hostname: import_node_os3.default.hostname(),
        rootPath,
        path: await (0, import_promises4.realpath)(resolved),
        relativePath: import_node_path4.default.relative(rootPath, resolved) || ".",
        checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
        directoryIdentity: directoryIdentity(before),
        runnerStateDirectory: journal,
        runnerGeneration: request.target.runnerGeneration || 1,
        resourceMachineId: request.target.resourceMachineId || "local:" + import_node_os3.default.hostname()
      };
    } else {
      const explorer = operation.kind === "browse-directory" && operation.view === "explorer";
      const entries = [];
      let omitted = 0, count = 0;
      for await (const entry of await (0, import_promises4.opendir)(resolved)) {
        request.signal.throwIfAborted();
        assert(++count <= 2e4, 413, "DIRECTORY_LARGE", "Directory con oltre 20.000 elementi: scegli una sottocartella.");
        const entryPath = import_node_path4.default.join(resolved, entry.name), entryRelative = import_node_path4.default.relative(root, entryPath);
        if (reserved(entryPath)) {
          if (!explorer) omitted++;
          continue;
        }
        const child = describeEntry(entry, entryPath, entryRelative);
        if (child.restriction && !explorer) {
          omitted++;
          continue;
        }
        entries.push(child);
      }
      entries.sort((a, b) => Number(b.kind === "directory") - Number(a.kind === "directory") || a.name.localeCompare(b.name, "en"));
      const fingerprint = sha256(JSON.stringify([resolved, before.dev, before.ino, before.mtimeMs, entries]));
      let offset = 0;
      if ("cursor" in operation && operation.cursor) {
        try {
          const parsed = JSON.parse(Buffer.from(operation.cursor, "base64url").toString("utf8"));
          assert(
            parsed.fingerprint === fingerprint && Number.isInteger(parsed.offset) && parsed.offset >= 0 && parsed.offset <= entries.length,
            409,
            "DIRECTORY_CHANGED",
            "La cartella \xE8 cambiata: aggiornala prima di continuare."
          );
          offset = parsed.offset;
        } catch (error) {
          if (error instanceof Error && "status" in error) throw error;
          assert(false, 400, "CURSOR", "Cursore directory non valido.");
        }
      }
      const page = entries.slice(offset, offset + 200);
      data = {
        rootPath: root,
        path: resolved,
        parent: resolved === root ? void 0 : import_node_path4.default.dirname(resolved),
        entries: page,
        omitted,
        nextCursor: offset + page.length < entries.length ? Buffer.from(JSON.stringify({ fingerprint, offset: offset + page.length })).toString("base64url") : void 0
      };
    }
    const after = await (0, import_promises4.lstat)(await workspace5.resolve(relative));
    assert(before.dev === after.dev && before.ino === after.ino && !after.isSymbolicLink(), 409, "DIRECTORY_CHANGED", "La directory \xE8 cambiata durante la lettura.");
  }
  await request.assertReadable?.();
  return { ok: true, output: JSON.stringify(data), data, evidence: [{ kind: operation.kind, targetId: request.target.id, workspace: request.workspace || ".", startedAt, finishedAt: (/* @__PURE__ */ new Date()).toISOString() }] };
}

// src/execution/file-changes.ts
var digest = /^[0-9a-f]{64}$/u;
function isFileObservation(value2) {
  if (!value2 || typeof value2 !== "object") return false;
  const change = value2;
  return typeof change.path === "string" && change.path.length > 0 && change.path.length <= 4096 && !change.path.startsWith("/") && !change.path.split("/").some((part) => !part || part === "." || part === "..") && !/[\\:\x00-\x1f\x7f]/u.test(change.path) && !workbenchProtectedPath(change.path) && change.beforeSha256 !== change.sha256 && (change.beforeSha256 === null || typeof change.beforeSha256 === "string" && digest.test(change.beforeSha256)) && (change.sha256 === null || typeof change.sha256 === "string" && digest.test(change.sha256));
}
function compareFileSnapshots(before, after) {
  const changes = [];
  for (const [path18, sha2562] of after) {
    const previous = before.get(path18);
    if (previous !== sha2562) changes.push({ path: path18, beforeSha256: previous ?? null, sha256: sha2562 });
  }
  for (const [path18, beforeSha256] of before) {
    if (!after.has(path18)) changes.push({ path: path18, beforeSha256, sha256: null });
  }
  return changes;
}
function previousTextSnapshot() {
  const texts = /* @__PURE__ */ new Map();
  let bytes = 0;
  return {
    texts,
    canRememberText: (path18, size2) => texts.size < 256 && size2 <= 128e3 && bytes + size2 <= 2e6 && !workbenchProtectedPath(path18),
    rememberText: (path18, content) => {
      if (content.includes(0)) return;
      try {
        const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(content);
        texts.set(path18, text);
        bytes += content.length;
      } catch {
      }
    }
  };
}
async function observedPatches(workspace5, previous, changes, observation) {
  const evidence = [];
  for (const change of changes.slice(0, 8)) {
    if (!isFileObservation(change)) continue;
    const before = previous.get(change.path);
    if (change.beforeSha256 !== null && (before === void 0 || sha256(before) !== change.beforeSha256)) continue;
    let after;
    if (change.sha256 !== null) {
      try {
        after = await workspace5.read(change.path);
      } catch {
        workspace5.signal.throwIfAborted();
        continue;
      }
      if (sha256(after) !== change.sha256) continue;
    }
    evidence.push({ ...observation, kind: "file-change", patch: writePatch(change.path, before, after) });
  }
  return evidence;
}

// src/execution/controlled-command.ts
var import_node_path5 = __toESM(require("node:path"), 1);
var import_node_os4 = require("node:os");
var import_node_crypto6 = require("node:crypto");
var import_node_fs3 = require("node:fs");
var import_promises5 = require("node:fs/promises");

// src/execution/process.ts
var import_node_child_process2 = require("node:child_process");
var import_node_crypto4 = require("node:crypto");
var MAX_OUTPUT = 96e3;
var GATED_PROCESS = 'const fs=require("node:fs"),cp=require("node:child_process");if(fs.readFileSync(3,"utf8")!=="execute")process.exit(125);const a=JSON.parse(process.argv[1]),n=Number(process.argv[2]||0);const p=cp.spawn(a[0],a.slice(1),{stdio:["inherit","inherit","inherit","ignore",...Array.from({length:n},(_,i)=>4+i)],shell:false});p.on("error",e=>{console.error(e.message);process.exit(127)});p.on("exit",(code,signal)=>{if(signal)process.kill(process.pid,signal);else process.exit(code??1)});';
function cleanEnvironment() {
  const env6 = {};
  for (const key of ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TMPDIR", "SystemRoot", "COMSPEC", "PATHEXT"]) {
    if (process.env[key] !== void 0) env6[key] = process.env[key];
  }
  env6.GIT_TERMINAL_PROMPT = "0";
  env6.GIT_CONFIG_NOSYSTEM = "1";
  return env6;
}
async function runProcess(argv, options) {
  if (!argv.length || argv.length > (options.passFiles ? 24e3 : 100) || argv.some((v) => typeof v !== "string" || v.length > 16384 || v.includes("\0")) || !argv[0]) throw new Error("Invalid configured command argv.");
  if (options.passFiles && (options.passFiles.length > 8 || options.passFiles.some((fd) => !Number.isSafeInteger(fd) || fd < 0))) throw new Error("Invalid inherited execution descriptors.");
  options.signal.throwIfAborted();
  const timeoutMs = options.timeoutMs ?? 9e4;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 50 || timeoutMs > 18e5) throw new Error("Invalid execution timeout.");
  return await new Promise((resolve, reject) => {
    const startedAt = (/* @__PURE__ */ new Date()).toISOString();
    const environment = cleanEnvironment();
    if (options.userSystemd && process.platform === "linux" && process.getuid) environment.XDG_RUNTIME_DIR = "/run/user/" + process.getuid();
    for (const [key, value2] of Object.entries(options.artifactEnvironment ?? {})) {
      if (!/^YED1Z_(?:ARTIFACT|PREVIOUS_ARTIFACT)_[A-Z_]+$/u.test(key) || typeof value2 !== "string" || value2.includes("\0") || value2.length > 16384) throw new Error("Invalid artifact environment.");
      environment[key] = value2;
    }
    const child = (0, import_node_child_process2.spawn)(options.onProcess ? process.execPath : argv[0], options.onProcess ? ["-e", GATED_PROCESS, JSON.stringify(argv), String(options.passFiles?.length ?? 0)] : argv.slice(1), {
      cwd: options.cwd,
      shell: false,
      env: environment,
      windowsHide: true,
      detached: process.platform !== "win32",
      stdio: ["pipe", "pipe", "pipe", options.onProcess ? "pipe" : "ignore", ...options.passFiles ?? []]
    });
    let output2 = "", size2 = 0, timedOut = false, cancelled = false, stopping = false;
    const digest2 = (0, import_node_crypto4.createHash)("sha256");
    const append = (chunk) => {
      size2 += chunk.length;
      digest2.update(chunk);
      const text = chunk.toString("utf8");
      output2 = (output2 + text).slice(-MAX_OUTPUT);
      options.onData?.(text);
    };
    const stop = () => {
      if (stopping) return;
      stopping = true;
      const pid = child.pid;
      if (pid && process.platform !== "win32") {
        try {
          process.kill(-pid, "SIGTERM");
        } catch {
        }
        const escalation = setTimeout(() => {
          try {
            process.kill(-pid, "SIGKILL");
          } catch {
          }
        }, 500);
        escalation.unref();
      } else child.kill("SIGKILL");
    };
    const onAbort = () => {
      cancelled = true;
      stop();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, timeoutMs);
    options.signal.addEventListener("abort", onAbort, { once: true });
    const cleanup = () => {
      clearTimeout(timer);
      options.signal.removeEventListener("abort", onAbort);
    };
    child.on("spawn", () => {
      if (!options.onProcess) return;
      const gate = child.stdio[3];
      try {
        if (child.pid) options.onProcess({ pid: child.pid, state: "started" });
        gate.end("execute");
      } catch (error) {
        gate.end();
        cleanup();
        stop();
        reject(error);
      }
    });
    child.stdio[3]?.on("error", () => {
    });
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.stdin.on("error", () => {
    });
    child.on("error", (error) => {
      cleanup();
      reject(error);
    });
    child.on("close", (code, signal) => {
      cleanup();
      try {
        if (options.onProcess && child.pid) options.onProcess({ pid: child.pid, state: "closed" });
      } catch (error) {
        reject(error);
        return;
      }
      resolve({
        ok: code === 0 && !timedOut && !cancelled,
        output: output2,
        exitCode: code,
        signal,
        timedOut,
        cancelled,
        truncated: size2 > MAX_OUTPUT,
        outputSha256: digest2.digest("hex"),
        startedAt,
        finishedAt: (/* @__PURE__ */ new Date()).toISOString()
      });
    });
    child.stdin.end(options.input ?? "");
    if (options.signal.aborted) onAbort();
  });
}

// src/execution/process-resources.ts
var import_node_crypto5 = require("node:crypto");
var import_node_child_process3 = require("node:child_process");
var import_node_util2 = require("node:util");
var PROCESS_RESOURCES = { memoryBytes: 2147483648, tasks: 128, cpuPercent: 100, swapBytes: 0 };
var guard = String.raw`const fs=require('node:fs'),cp=require('node:child_process');
const [unit,seconds,descriptors,...args]=process.argv.slice(1);const uid=process.getuid();
try{
 const cg=fs.readFileSync('/proc/self/cgroup','utf8').trim();const match=/^0::(\/user\.slice\/[a-zA-Z0-9_./@-]+)$/.exec(cg);
 if(!match||match[1].includes('..')||!match[1].endsWith('/'+unit)||!match[1].startsWith('/user.slice/user-'+uid+'.slice/'))throw Error();
 const root='/sys/fs/cgroup'+match[1],get=name=>fs.readFileSync(root+'/'+name,'utf8').trim();
 const [quota,period]=get('cpu.max').split(' ').map(Number);
 if(get('memory.max')!=='2147483648'||get('memory.swap.max')!=='0'||get('pids.max')!=='128'||!quota||!period||quota>period)throw Error();
 const runtime=cp.execFileSync('/usr/bin/systemctl',['--user','show',unit,'--value','--property=RuntimeMaxUSec'],{encoding:'utf8',timeout:2000,maxBuffer:16000}).trim();
 const duration=runtime.split(' ').reduce((sum,part)=>{const m=/^(\d+)(min|s)$/.exec(part);return m?sum+Number(m[1])*(m[2]==='min'?60:1):NaN;},0);
 if(duration!==Number(seconds))throw Error();
}catch{console.error('COMMAND_RESOURCE_BOUNDARY_UNAVAILABLE');process.exit(125);}
const n=Number(descriptors);const p=cp.spawn(args[0],args.slice(1),{shell:false,stdio:['inherit','inherit','inherit','ignore',...Array.from({length:n},(_,i)=>4+i)]});
p.on('error',()=>{console.error('COMMAND_SANDBOX_UNAVAILABLE');process.exit(127)});p.on('exit',(code,signal)=>{if(signal)process.kill(process.pid,signal);else process.exit(code??1)});`;
function processResourceScope(command, node, timeoutMs, descriptors) {
  const unit = "yed1z-command-" + (0, import_node_crypto5.randomUUID)() + ".scope", seconds = Math.ceil(timeoutMs / 1e3) + 5;
  return { unit, argv: [
    "/usr/bin/systemd-run",
    "--user",
    "--scope",
    "--quiet",
    "--expand-environment=no",
    "--unit=" + unit,
    "--property=MemoryMax=" + PROCESS_RESOURCES.memoryBytes,
    "--property=MemorySwapMax=0",
    "--property=TasksMax=" + PROCESS_RESOURCES.tasks,
    "--property=CPUQuota=100%",
    "--property=RuntimeMaxSec=" + seconds,
    node,
    "-e",
    guard,
    unit,
    String(seconds),
    String(descriptors),
    ...command
  ] };
}
async function stopProcessScope(unit) {
  if (!/^yed1z-command-[a-f0-9-]+\.scope$/u.test(unit)) throw new Error("Invalid command scope.");
  await (0, import_node_util2.promisify)(import_node_child_process3.execFile)("/usr/bin/systemctl", ["--user", "stop", unit], {
    env: { PATH: "/usr/bin:/bin", XDG_RUNTIME_DIR: "/run/user/" + process.getuid() },
    timeout: 3e3,
    maxBuffer: 16e3
  }).catch(() => {
  });
}

// src/shared/turn-trace.ts
function redactSensitiveText(value2) {
  return value2.replace(/\bBearer\s+[^\s"']+/gi, "Bearer [redacted]").replace(/((?:api[_-]?key|access[_-]?token|password|secret|--token)\s*(?:[:=]\s*|\s+))(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi, "$1[redacted]").replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/gi, "$1[redacted]@").replace(/\b(?:sk-|ghp_|github_pat_)[a-zA-Z0-9_-]{12,}/g, "[redacted]");
}
function terminalReceipt(command, cwd, output2, truncated, exitCode) {
  const display = Array.isArray(command) ? command.map((arg) => /^[a-z0-9/:.,_=@%+-]+$/i.test(arg) ? arg : JSON.stringify(arg)).join(" ") : command;
  const clean = output2 === void 0 ? void 0 : redactSensitiveText(output2);
  return {
    command: redactSensitiveText(display).slice(0, 2048) + (display.length > 2048 ? "\u2026" : ""),
    cwd,
    output: clean?.slice(-4096),
    outputTruncated: truncated || (clean?.length ?? 0) > 4096,
    exitCode
  };
}
function visibleToolText(text) {
  return redactSensitiveText(text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, "").replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, "[redacted]").replace(/((?:api[_-]?key|token|password|secret)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi, "$1[redacted]"));
}

// src/execution/controlled-command.ts
var COMMAND_SANDBOX = "linux-bwrap-v1";
var unavailable = () => new AppError(
  409,
  "COMMAND_SANDBOX_UNAVAILABLE",
  "Il terminale proposto richiede bwrap e un cgroup systemd utente verificato. Configura il servizio utente Linux con delega memoria/processi/CPU oppure usa una ricetta autorizzata."
);
var baseSandbox = [
  "--die-with-parent",
  "--unshare-all",
  "--new-session",
  "--cap-drop",
  "ALL",
  "--clearenv",
  "--ro-bind",
  "/usr",
  "/usr",
  "--symlink",
  "usr/bin",
  "/bin",
  "--symlink",
  "usr/sbin",
  "/sbin",
  "--symlink",
  "usr/lib",
  "/lib",
  "--symlink",
  "usr/lib64",
  "/lib64",
  "--proc",
  "/proc",
  "--dev",
  "/dev",
  "--tmpfs",
  "/tmp",
  "--dir",
  "/tmp/home",
  "--setenv",
  "HOME",
  "/tmp/home",
  "--setenv",
  "TMPDIR",
  "/tmp",
  "--setenv",
  "LANG",
  "C.UTF-8",
  "--setenv",
  "PATH",
  "/runtime/bin:/usr/local/bin:/usr/bin:/bin",
  "--setenv",
  "GIT_TERMINAL_PROMPT",
  "0",
  "--setenv",
  "GIT_CONFIG_NOSYSTEM",
  "1"
];
var maximumMountBytes = 2 * 1024 * 1024;
async function sandboxArguments(args) {
  const directory = await (0, import_promises5.mkdtemp)(import_node_path5.default.join((0, import_node_os4.tmpdir)(), "yed1z-mounts-"));
  const file = import_node_path5.default.join(directory, "args");
  let handle;
  try {
    await (0, import_promises5.writeFile)(file, args.join("\0") + "\0", { flag: "wx", mode: 384 });
    handle = await (0, import_promises5.open)(file, import_node_fs3.constants.O_RDONLY | import_node_fs3.constants.O_NOFOLLOW);
    await (0, import_promises5.rm)(directory, { recursive: true });
    return handle;
  } catch (error) {
    await handle?.close();
    await (0, import_promises5.rm)(directory, { recursive: true, force: true });
    throw error;
  }
}
async function commandSandboxAvailable(signal) {
  if (process.platform !== "linux") return false;
  let system, mountArgs, unit;
  try {
    const bwrap = await (0, import_promises5.lstat)("/usr/bin/bwrap");
    if (!bwrap.isFile() || bwrap.uid !== 0 || (bwrap.mode & 3090) !== 0) return false;
    const runtime = await nodeRuntime();
    if (!runtime) return false;
    system = await (0, import_promises5.open)("/usr", import_node_fs3.constants.O_RDONLY | import_node_fs3.constants.O_DIRECTORY);
    const marker = "yed1z-sandbox-" + (0, import_node_crypto6.randomUUID)();
    mountArgs = await sandboxArguments(["--ro-bind-fd", "4", "/usr", "--bind-fd", "5", "/probe"]);
    const scoped = processResourceScope(["/usr/bin/bwrap", ...baseSandbox, "--args", "6", "--", "/usr/bin/printf", "%s", marker], runtime.node, 4e3, 3);
    unit = scoped.unit;
    const observed = await runProcess(scoped.argv, { signal, timeoutMs: 5e3, passFiles: [system.fd, system.fd, mountArgs.fd], userSystemd: true });
    return observed.ok && observed.output === marker;
  } catch {
    signal.throwIfAborted();
    return false;
  } finally {
    await system?.close();
    await mountArgs?.close();
    if (unit) await stopProcessScope(unit);
  }
}
function validateProposedProcess(value2) {
  assert(
    typeof value2.executable === "string" && value2.executable.length > 0 && value2.executable.length <= 4096 && !/[\x00-\x1f\x7f]/u.test(value2.executable) && Array.isArray(value2.args) && value2.args.length <= 99 && value2.args.every((arg) => typeof arg === "string" && arg.length <= 16384 && !arg.includes("\0")) && JSON.stringify(value2.args).length <= 65536 && (value2.cwd === void 0 || typeof value2.cwd === "string") && (value2.timeoutMs === void 0 || Number.isSafeInteger(value2.timeoutMs) && value2.timeoutMs >= 50 && value2.timeoutMs <= 3e5),
    400,
    "COMMAND_ARGUMENTS",
    "Specifica eseguibile, argomenti e directory entro i limiti del terminale."
  );
}
var within = (root, file) => file === root || file.startsWith(root + import_node_path5.default.sep);
async function nodeRuntime() {
  const candidates = process.versions.electron ? (process.env.PATH ?? "").split(import_node_path5.default.delimiter).filter(import_node_path5.default.isAbsolute).map((folder) => import_node_path5.default.join(folder, "node")) : [process.execPath];
  for (const candidate of candidates) {
    const node = await (0, import_promises5.realpath)(candidate).catch(() => void 0);
    if (!node) continue;
    const entry = await (0, import_promises5.lstat)(node);
    if (!entry.isFile() || entry.nlink !== 1) continue;
    try {
      await (0, import_promises5.access)(node, import_node_fs3.constants.X_OK);
    } catch {
      continue;
    }
    const parent = import_node_path5.default.dirname(node);
    return { node, root: import_node_path5.default.basename(parent) === "bin" ? import_node_path5.default.dirname(parent) : parent };
  }
}
async function executablePath(executable, root) {
  const runtime = await nodeRuntime();
  const candidates = import_node_path5.default.isAbsolute(executable) ? [executable] : executable.includes("/") ? [import_node_path5.default.resolve(root, executable)] : executable === "node" && runtime ? [runtime.node] : (process.env.PATH ?? "/usr/bin:/bin").split(import_node_path5.default.delimiter).filter(import_node_path5.default.isAbsolute).map((folder) => import_node_path5.default.join(folder, executable));
  for (const candidate of candidates) {
    const absolute = await (0, import_promises5.realpath)(candidate).catch(() => void 0);
    if (!absolute) continue;
    if (!within("/usr", absolute) && !(runtime && (absolute === runtime.node || within(import_node_path5.default.join(runtime.root, "lib/node_modules/npm"), absolute))) && !within(root, absolute)) continue;
    if (within(root, absolute) && commandPrivatePath(import_node_path5.default.relative(root, absolute))) continue;
    const entry = await (0, import_promises5.lstat)(absolute);
    if (!entry.isFile() || entry.nlink !== 1) continue;
    try {
      await (0, import_promises5.access)(absolute, import_node_fs3.constants.X_OK);
      return absolute;
    } catch {
    }
  }
  throw new AppError(409, "COMMAND_EXECUTABLE", "Eseguibile non disponibile nei runtime installati o nel workspace autorizzato.");
}
var buildDirectories = /* @__PURE__ */ new Set(["node_modules", ".venv", "venv", ".next", "dist", "build"]);
var privateHomeFiles = /* @__PURE__ */ new Set([".bashrc", ".bash_profile", ".bash_login", ".bash_logout", ".profile", ".zshrc", ".zprofile", ".zshenv", ".zlogin", ".zlogout", ".claude.json"]);
function commandPrivatePath(relative) {
  return relative.split("/").some((part) => privateHomeFiles.has(part.toLowerCase()) || !buildDirectories.has(part.toLowerCase()) && workbenchProtectedPath(part));
}
async function homeCommandDirectories(root, cwd, executable, args) {
  if (root !== (0, import_node_os4.homedir)() && !/^\/home\/[^/]+$/u.test(root)) return;
  const directories = /* @__PURE__ */ new Set();
  for (const candidate of [cwd, executable, ...args.filter((arg) => !arg.startsWith("-"))]) {
    const absolute = import_node_path5.default.resolve(cwd, candidate);
    if (!within(root, absolute) || absolute === root) continue;
    const child = import_node_path5.default.relative(root, absolute).split(import_node_path5.default.sep)[0];
    if (commandPrivatePath(child)) continue;
    const entry = await (0, import_promises5.lstat)(import_node_path5.default.join(root, child)).catch((error) => {
      if (error.code === "ENOENT") return;
      throw error;
    });
    if (entry?.isDirectory()) directories.add(child);
  }
  return directories;
}
async function masks(root, fd, signal, homeDirectories) {
  const result2 = [], queue = ["."];
  let entries = 0, bytes = 0;
  for (const directory of queue) {
    signal.throwIfAborted();
    assert(
      queue.length <= 4e3 && entries <= 1e5,
      409,
      "COMMAND_WORKSPACE_LIMIT",
      "La cartella \xE8 troppo ampia per verificare il confine del terminale. Seleziona una sottocartella."
    );
    const stream = await (0, import_promises5.opendir)(import_node_path5.default.join("/proc/self/fd/" + fd, directory));
    for await (const entry of stream) {
      signal.throwIfAborted();
      assert(++entries <= 1e5, 409, "COMMAND_WORKSPACE_LIMIT", "Seleziona una sottocartella per il terminale.");
      const relative = import_node_path5.default.posix.join(directory, entry.name), full = import_node_path5.default.join(root, relative);
      const info = await (0, import_promises5.lstat)(import_node_path5.default.join("/proc/self/fd/" + fd, relative));
      const unselectedDirectory = directory === "." && info.isDirectory() && homeDirectories && !homeDirectories.has(entry.name);
      const privateEntry = unselectedDirectory || commandPrivatePath(relative) || info.isFile() && info.nlink !== 1 || !info.isFile() && !info.isDirectory() && !info.isSymbolicLink();
      if (privateEntry) {
        assert(!info.isSymbolicLink(), 409, "COMMAND_PRIVATE_LINK", "La cartella contiene un collegamento privato. Seleziona una sottocartella disgiunta.");
        const flags = info.isDirectory() ? ["--tmpfs", full, "--remount-ro", full] : ["--ro-bind", "/dev/null", full];
        result2.push(...flags);
        for (const arg of flags) bytes += Buffer.byteLength(arg) + 1;
        assert(bytes <= maximumMountBytes, 409, "COMMAND_WORKSPACE_LIMIT", "Troppi percorsi protetti: seleziona una sottocartella.");
      } else if (info.isDirectory()) queue.push(relative);
    }
  }
  return result2;
}
async function executeControlledCommand(request, workspace5, op) {
  validateProposedProcess(op);
  if (!await commandSandboxAvailable(request.signal)) throw unavailable();
  const cwd = await workspace5.resolve(op.cwd ?? ".");
  assert(!commandPrivatePath(cwd), 403, "COMMAND_DIRECTORY", "La directory contiene dati privati.");
  const root = workspace5.root, executable = await executablePath(op.executable, root), handles = [];
  try {
    for (const file of [root, cwd, executable]) handles.push(await (0, import_promises5.open)(file, import_node_fs3.constants.O_RDONLY | import_node_fs3.constants.O_NOFOLLOW | (file === executable ? 0 : import_node_fs3.constants.O_DIRECTORY)));
    const [rootHandle, cwdHandle, exeHandle] = handles;
    const rootIdentity = directoryIdentity(await rootHandle.stat()), cwdIdentity = directoryIdentity(await cwdHandle.stat());
    const exe = await exeHandle.stat(), exeIdentity = sha256(JSON.stringify([exe.dev, exe.ino, exe.size, exe.ctimeMs, exe.mtimeMs]));
    const check = async () => {
      request.signal.throwIfAborted();
      await request.assertWritable?.();
      assert(
        await (0, import_promises5.realpath)(root) === root && directoryIdentity(await (0, import_promises5.lstat)(root)) === rootIdentity && await (0, import_promises5.realpath)(cwd) === cwd && directoryIdentity(await (0, import_promises5.lstat)(cwd)) === cwdIdentity,
        409,
        "WORKSPACE_CHANGED",
        "La destinazione del terminale \xE8 cambiata. Seleziona di nuovo la cartella."
      );
      const current = await (0, import_promises5.lstat)(executable);
      assert(
        sha256(JSON.stringify([current.dev, current.ino, current.size, current.ctimeMs, current.mtimeMs])) === exeIdentity,
        409,
        "COMMAND_EXECUTABLE_CHANGED",
        "L\u2019eseguibile \xE8 cambiato dopo la proposta."
      );
    };
    await check();
    const homeDirectories = await homeCommandDirectories(root, cwd, executable, op.args);
    await masks(root, rootHandle.fd, request.signal, homeDirectories);
    const timeoutMs = op.timeoutMs ?? 9e4;
    const detail = `Target: ${request.target.id}
Workspace: ${root}
Directory: ${cwd}
Executable: ${executable}
Argv: ${JSON.stringify(op.args)}
Timeout: ${timeoutMs} ms
Sandbox: ${COMMAND_SANDBOX}; filesystem del workspace, runtime in sola lettura, rete disabilitata, credenziali protette.
Process tree: 2 GiB memory, no swap, 128 tasks, 1 CPU.
Root identity: ${rootIdentity}
Directory identity: ${cwdIdentity}
Executable identity: ${exeIdentity}`;
    const approvalDetail = homeDirectories ? detail + "\nSottocartelle della home incluse: " + JSON.stringify([...homeDirectories].sort()) : detail;
    const approved = await request.approve({
      kind: "command",
      requiresExplicitApproval: true,
      title: `Esegui ${op.executable}`,
      detail: approvalDetail,
      targetId: request.target.id,
      workspace: request.workspace ?? ".",
      digest: sha256(approvalDetail)
    });
    if (!approved) return { ok: false, denied: true, output: "Comando rifiutato. Comando proposto non eseguito; non riproporre l\u2019effetto con un altro strumento.", evidence: [] };
    await check();
    const masked = await masks(root, rootHandle.fd, request.signal, homeDirectories);
    const runtime = await nodeRuntime();
    const runtimeArgs = ["--dir", "/runtime/bin"];
    if (runtime) runtimeArgs.push("--ro-bind", runtime.node, "/runtime/bin/node");
    let sandboxExecutable = executable;
    if (runtime?.node === executable) sandboxExecutable = "/runtime/bin/node";
    else if (runtime && !within("/usr", executable)) {
      const npm = import_node_path5.default.join(runtime.root, "lib/node_modules/npm");
      if (within(npm, executable)) {
        assert(await (0, import_promises5.realpath)(npm) === npm, 409, "COMMAND_EXECUTABLE", "Il runtime npm deve essere una directory installata, non un collegamento.");
        const mounted = "/runtime/lib/node_modules/npm";
        runtimeArgs.push("--ro-bind", npm, mounted);
        sandboxExecutable = import_node_path5.default.join(mounted, import_node_path5.default.relative(npm, executable));
      }
    }
    const mountArgs = await sandboxArguments([
      "--bind-fd",
      "4",
      root,
      "--bind-fd",
      "5",
      cwd,
      ...masked,
      "--ro-bind-fd",
      "6",
      sandboxExecutable
    ]);
    handles.push(mountArgs);
    const command = [
      "/usr/bin/bwrap",
      ...baseSandbox,
      ...runtimeArgs,
      "--args",
      "7",
      "--chdir",
      cwd,
      "--",
      "/usr/bin/prlimit",
      "--as=17179869184",
      "--nproc=256",
      `--cpu=${Math.ceil(timeoutMs / 1e3) + 1}`,
      "--fsize=536870912",
      "--nofile=1024",
      "--",
      sandboxExecutable,
      ...op.args
    ];
    assert(JSON.stringify(command).length < 12e4, 409, "COMMAND_WORKSPACE_LIMIT", "La proposta supera i limiti del terminale.");
    const previous = previousTextSnapshot();
    const snapshot = async (before2 = false) => {
      const files = /* @__PURE__ */ new Map();
      const bounded = new Workspace(root, AbortSignal.any([request.signal, AbortSignal.timeout(1500)]));
      const exclude = (relative) => workbenchProtectedPath(relative) || commandPrivatePath(relative) || !!homeDirectories && relative.includes("/") && !homeDirectories.has(relative.split("/")[0]);
      try {
        await workspaceDigest(bounded, files, { ...before2 ? previous : void 0, exclude });
        return files;
      } catch {
        request.signal.throwIfAborted();
        return void 0;
      }
    };
    const before = await snapshot(true);
    await check();
    assert(runtime, 409, "COMMAND_SANDBOX_UNAVAILABLE", "Il runtime Node del sandbox non \xE8 disponibile.");
    const scoped = processResourceScope(command, runtime.node, timeoutMs, handles.length);
    let observed;
    try {
      observed = await runProcess(scoped.argv, { signal: request.signal, timeoutMs, userSystemd: true, passFiles: handles.map((handle) => handle.fd), onProcess: request.recordProcess });
    } finally {
      await stopProcessScope(scoped.unit);
    }
    const terminal = terminalReceipt([op.executable, ...op.args], cwd, observed.output, observed.truncated, observed.exitCode);
    const evidence = { ...observed, output: void 0, kind: "process", targetId: request.target.id, workspace: request.workspace ?? ".", terminal };
    const result2 = { ok: observed.ok, output: observed.output, exitCode: observed.exitCode, evidence: [evidence], data: { sandbox: COMMAND_SANDBOX, resources: PROCESS_RESOURCES, network: false, fileChangesUnavailable: true } };
    if (observed.cancelled || observed.timedOut) return result2;
    await check();
    const after = before && await snapshot();
    if (before && after) {
      const all = compareFileSnapshots(before, after), fileChanges = all.slice(0, 256);
      result2.changedFiles = fileChanges.map((change) => change.path);
      result2.data = { sandbox: COMMAND_SANDBOX, resources: PROCESS_RESOURCES, network: false, fileChanges, ...all.length > 256 ? { fileChangesTruncated: true } : {} };
      result2.evidence.push(...await observedPatches(workspace5, previous.texts, fileChanges, {
        targetId: evidence.targetId,
        workspace: evidence.workspace,
        startedAt: evidence.startedAt,
        finishedAt: evidence.finishedAt
      }));
    }
    return result2;
  } finally {
    await Promise.all(handles.map((handle) => handle.close()));
  }
}

// src/execution/worktree.ts
var import_node_crypto7 = require("node:crypto");
var import_promises6 = require("node:fs/promises");
var import_node_path6 = __toESM(require("node:path"), 1);

// src/execution/worktree-process.ts
var import_node_async_hooks = require("node:async_hooks");
var gitProcessRecorder = new import_node_async_hooks.AsyncLocalStorage();

// src/execution/worktree.ts
var GIT_ID = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u;
async function git(cwd, args, signal, input) {
  return runProcess(["git", "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "user.name=yed1z", "-c", "user.email=yed1z@localhost", ...args], { cwd, signal, timeoutMs: 6e4, input, onProcess: gitProcessRecorder.getStore() });
}
async function gitOutput(cwd, args, signal, errorCode = "WORKTREE") {
  const result2 = await git(cwd, args, signal);
  signal.throwIfAborted();
  assert(result2.ok && !result2.truncated, 409, errorCode, result2.truncated ? "Risultato Git troppo grande per questa operazione." : `Git: ${result2.output.trim().slice(-1200)}`);
  return result2.output;
}
async function hasPath(file) {
  try {
    await (0, import_promises6.lstat)(file);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}
async function repositoryIdentity(directory, signal) {
  const commonDir = (await gitOutput(directory, ["rev-parse", "--path-format=absolute", "--git-common-dir"], signal)).trim();
  return sha256(await (0, import_promises6.realpath)(commonDir));
}
function worktreePath(sourceWorkspace = ".", runId) {
  assert(/^run_[a-f0-9]{32}$/u.test(runId), 400, "WORKTREE", "Identificatore del worktree non valido.");
  return import_node_path6.default.posix.join(sourceWorkspace, ".git", WORKTREE_DIRECTORY, runId);
}
async function identifyWorktree(target, sourceWorkspace, runId, signal) {
  assert(target.kind === "local", 409, "WORKTREE_TARGET", "I worktree gestiti richiedono un target Git locale.");
  const source = await workspaceRoot(target.workspaceRoot, sourceWorkspace);
  const top = (await gitOutput(source, ["rev-parse", "--show-toplevel"], signal)).trim();
  assert(await (0, import_promises6.realpath)(top) === source, 409, "WORKTREE_ROOT", "Per un worktree usa la radice di un repository Git.");
  const commonDir = (await gitOutput(source, ["rev-parse", "--path-format=absolute", "--git-common-dir"], signal)).trim();
  assert(await (0, import_promises6.realpath)(commonDir) === import_node_path6.default.join(source, ".git"), 409, "WORKTREE_ROOT", "Seleziona il checkout Git principale con metadata locali.");
  const baseCommit = (await gitOutput(source, ["rev-parse", "--verify", "HEAD"], signal)).trim();
  assert(GIT_ID.test(baseCommit), 409, "WORKTREE_BASE", "Il repository richiede un commit di partenza.");
  const ref = await git(source, ["symbolic-ref", "--quiet", "HEAD"], signal);
  const sourceRef = ref.ok && ref.output.trim().startsWith("refs/heads/") ? ref.output.trim() : void 0;
  return { workspace: worktreePath(sourceWorkspace, runId), baseCommit, sourceRef, sourceRepository: await repositoryIdentity(source, signal), state: "preparing", createdAt: now() };
}
async function ensureWorktree(target, sourceWorkspace, info, runId, signal) {
  assert(info.workspace === worktreePath(sourceWorkspace, runId) && info.state !== "removed", 409, "WORKTREE", "Il worktree della missione non \xE8 disponibile.");
  const source = await workspaceRoot(target.workspaceRoot, sourceWorkspace);
  assert(await repositoryIdentity(source, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il repository di origine \xE8 cambiato.");
  const root = await (0, import_promises6.realpath)(target.workspaceRoot);
  const parent = import_node_path6.default.dirname(import_node_path6.default.join(root, info.workspace));
  await (0, import_promises6.mkdir)(parent, { mode: 448, recursive: true });
  assert(await (0, import_promises6.realpath)(parent) === parent, 409, "WORKTREE", "La directory dei worktree deve essere locale e senza collegamenti simbolici.");
  const checkout = import_node_path6.default.join(root, info.workspace);
  if (!await hasPath(checkout)) {
    assert(info.state === "preparing", 409, "WORKTREE_MISSING", "Il worktree \xE8 stato spostato o rimosso. Recuperalo prima di riprendere.");
    await gitOutput(source, ["worktree", "add", "--detach", "--", checkout, info.baseCommit], signal);
  }
  assert(await (0, import_promises6.realpath)(checkout) === checkout && await repositoryIdentity(checkout, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il percorso del worktree non corrisponde al repository di origine.");
}
async function createCandidate(target, info, runId, signal) {
  const suffix = worktreePath(".", runId);
  assert(info.workspace === suffix || info.workspace.endsWith("/" + suffix), 409, "WORKTREE", "Percorso del worktree non valido.");
  const checkout = await workspaceRoot(target.workspaceRoot, info.workspace);
  assert(await repositoryIdentity(checkout, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il repository di lavoro \xE8 cambiato.");
  const head = (await gitOutput(checkout, ["rev-parse", "--verify", "HEAD"], signal)).trim();
  const detached = await git(checkout, ["symbolic-ref", "--quiet", "HEAD"], signal);
  assert(!detached.ok, 409, "WORKTREE_HEAD", "Il checkout \xE8 passato a un ramo. Consultalo prima di creare una consegna.");
  if (head !== info.baseCommit && head !== info.candidateCommit) {
    const priorCandidates = (await gitOutput(checkout, ["for-each-ref", "--format=%(objectname)", `refs/yed1z/runs/${runId}/`], signal)).trim().split("\n");
    assert(priorCandidates.includes(head), 409, "WORKTREE_HEAD", "Il checkout \xE8 passato a un commit esterno. Consultalo prima di creare una consegna.");
  }
  await gitOutput(checkout, ["read-tree", info.baseCommit], signal);
  const edited = (await gitOutput(checkout, ["ls-files", "-m", "-d", "-z"], signal)).split("\0").filter(Boolean);
  const untracked = (await gitOutput(checkout, ["ls-files", "-o", "--exclude-standard", "-z"], signal)).split("\0").filter(Boolean);
  assert(edited.every((file) => !protectedPath(file)), 409, "WORKTREE_PROTECTED", "La modifica contiene file protetti. Riesamina il worktree prima di creare una consegna.");
  const files = [.../* @__PURE__ */ new Set([...edited, ...untracked.filter((file) => !protectedPath(file))])].sort();
  for (let start = 0; start < files.length; start += 50) {
    await gitOutput(checkout, ["--literal-pathspecs", "add", "-A", "--", ...files.slice(start, start + 50)], signal);
  }
  const tree = (await gitOutput(checkout, ["write-tree"], signal)).trim();
  assert(GIT_ID.test(tree), 409, "WORKTREE", "Git non ha restituito un digest valido per la consegna.");
  const ref = `refs/yed1z/runs/${runId}/${tree}`;
  const existing = await git(checkout, ["rev-parse", "--verify", "--quiet", ref], signal);
  const commit = existing.ok ? existing.output.trim() : (await gitOutput(checkout, ["commit-tree", tree, "-p", info.baseCommit, "-m", `yed1z mission ${runId}`], signal)).trim();
  const expectedTree = (await gitOutput(checkout, ["rev-parse", `${commit}^{tree}`], signal)).trim();
  assert(GIT_ID.test(commit) && expectedTree === tree, 409, "WORKTREE", "Il riferimento della consegna non corrisponde ai file staged.");
  if (!existing.ok) await gitOutput(checkout, ["update-ref", ref, commit, "0".repeat(commit.length)], signal);
  if (head !== commit) await gitOutput(checkout, ["update-ref", "--no-deref", "HEAD", commit, head], signal);
  const diff = await git(checkout, ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "--binary", info.baseCommit, commit, "--"], signal);
  signal.throwIfAborted();
  assert(diff.ok, 409, "WORKTREE", "Git non ha prodotto la revisione del diff.");
  return { commit, ref, files, diff: diff.output, truncated: diff.truncated };
}
function candidateBranch(runId, commit) {
  return `refs/heads/yed1z/${runId}-${commit.slice(0, 12)}`;
}
async function inspectWorktreeEffect(target, sourceWorkspace, info, runId, kind, signal) {
  assert(target.kind === "local" && info.candidateCommit && GIT_ID.test(info.candidateCommit) && info.workspace === worktreePath(sourceWorkspace, runId), 409, "WORKTREE", "Candidato Git non valido.");
  const source = await workspaceRoot(target.workspaceRoot, sourceWorkspace);
  assert(await repositoryIdentity(source, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il repository di origine \xE8 cambiato.");
  const branch = candidateBranch(runId, info.candidateCommit);
  const ref = await git(source, ["rev-parse", "--verify", "--quiet", branch], signal);
  signal.throwIfAborted();
  const absent = ref.exitCode === 1 && !ref.output.trim() && !ref.timedOut && !ref.cancelled;
  const matches = ref.ok && ref.output.trim() === info.candidateCommit;
  assert(matches || kind === "promotion" && absent, 409, "WORKTREE_CONFLICT", "Il riferimento di consegna non permette di confermare l\u2019esito.");
  if (kind === "promotion") return { applied: matches, branch, evidence: matches ? `${branch} = ${info.candidateCommit}` : `Riferimento assente: ${branch}` };
  const checkout = import_node_path6.default.join(await (0, import_promises6.realpath)(target.workspaceRoot), info.workspace);
  const listing = await gitOutput(source, ["worktree", "list", "--porcelain", "-z"], signal);
  const registered = listing.split("\0").includes("worktree " + checkout);
  const present = await hasPath(checkout);
  assert(registered === present, 409, "WORKTREE_CONFLICT", "Il registro Git e il filesystem riportano stati diversi per il worktree.");
  if (present) assert(await (0, import_promises6.realpath)(checkout) === checkout && await repositoryIdentity(checkout, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il worktree di lavoro \xE8 cambiato.");
  return { applied: !present, branch, evidence: `Worktree ${info.workspace}: ${present ? "presente e registrato" : "assente dal filesystem e dal registro Git"}; ${branch} = ${info.candidateCommit}` };
}
async function promoteCandidate(target, sourceWorkspace, info, runId, signal) {
  assert(info.candidateCommit && GIT_ID.test(info.candidateCommit) && info.workspace === worktreePath(sourceWorkspace, runId), 409, "WORKTREE", "Nessun commit candidato per questa missione.");
  const source = await workspaceRoot(target.workspaceRoot, sourceWorkspace);
  assert(await repositoryIdentity(source, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il repository di origine \xE8 cambiato.");
  const branch = candidateBranch(runId, info.candidateCommit);
  const prior = await git(source, ["rev-parse", "--verify", "--quiet", branch], signal);
  if (prior.ok) {
    assert(prior.output.trim() === info.candidateCommit, 409, "WORKTREE_CONFLICT", "Il branch di consegna esiste gi\xE0 con un commit diverso.");
    return branch;
  }
  const ref = info.sourceRef ?? "HEAD";
  assert(ref === "HEAD" || ref.startsWith("refs/heads/") && !/[\x00-\x20\x7f]/u.test(ref), 409, "WORKTREE", "Riferimento Git di origine non valido.");
  const command = `start
verify ${ref} ${info.baseCommit}
create ${branch} ${info.candidateCommit}
prepare
commit
`;
  const result2 = await git(source, ["update-ref", "--stdin"], signal, command);
  signal.throwIfAborted();
  assert(result2.ok, 409, "WORKTREE_DRIFT", "La base Git \xE8 avanzata o il branch di consegna \xE8 gi\xE0 occupato. Il checkout di origine non \xE8 stato modificato.");
  return branch;
}
async function promotedSource(target, sourceWorkspace, info, signal) {
  assert(info.promotedRef && info.candidateCommit, 409, "WORKTREE_PROMOTION", "La consegna Git non \xE8 stata promossa.");
  const source = await workspaceRoot(target.workspaceRoot, sourceWorkspace);
  assert(await repositoryIdentity(source, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il repository di origine \xE8 cambiato.");
  const promoted = await git(source, ["rev-parse", "--verify", "--quiet", info.promotedRef], signal);
  assert(promoted.ok && promoted.output.trim() === info.candidateCommit, 409, "WORKTREE_PROMOTION", "Il riferimento promosso non identifica pi\xF9 la consegna.");
  return source;
}
async function removeWorktree(target, sourceWorkspace, info, runId, signal) {
  assert(info.workspace === worktreePath(sourceWorkspace, runId) && info.promotedRef && info.candidateCommit, 409, "WORKTREE", "La pulizia richiede una consegna promossa.");
  const source = await promotedSource(target, sourceWorkspace, info, signal);
  const checkout = import_node_path6.default.join(await (0, import_promises6.realpath)(target.workspaceRoot), info.workspace);
  if (!await hasPath(checkout)) return;
  assert(await (0, import_promises6.realpath)(checkout) === checkout && await repositoryIdentity(checkout, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il worktree di lavoro \xE8 cambiato.");
  const status = await gitOutput(checkout, ["status", "--porcelain=v1", "--untracked-files=all", "--ignored=matching"], signal);
  assert(!status.trim(), 409, "WORKTREE_DIRTY", "Il worktree contiene modifiche o file aggiuntivi. Rivedili prima della pulizia.");
  await gitOutput(source, ["worktree", "remove", "--", checkout], signal, "WORKTREE_DIRTY");
}
async function inspectReleaseTree(target, info, profile, signal) {
  const commit = info.candidateCommit;
  assert(target.kind === "local" && commit && GIT_ID.test(commit), 409, "RC_WORKTREE", "Serve un candidato Git verificabile.");
  const directory = await workspaceRoot(target.workspaceRoot, info.workspace);
  assert(await repositoryIdentity(directory, signal) === info.sourceRepository, 409, "RC_REPOSITORY", "Il repository candidato \xE8 cambiato.");
  const paths = [.../* @__PURE__ */ new Set([...profile.modules.map((m) => m.path), ...profile.reviewPaths])];
  const objects = /* @__PURE__ */ new Map();
  for (const file of paths) {
    const listing = await gitOutput(directory, ["ls-tree", "-z", "--full-tree", commit, "--", ":(literal)" + relativePath(file)], signal);
    const m = /^(100644|100755|040000|160000) (blob|tree|commit) ([a-f0-9]{40}(?:[a-f0-9]{24})?)\t([^\0]+)\0$/u.exec(listing);
    assert(m && m[4] === file, 409, "RC_MODULE", "Percorso assente o tipo di oggetto Git non supportato: " + file);
    objects.set(file, { mode: m[1], objectType: m[2], objectId: m[3] });
  }
  const modules = profile.modules.map((module2) => {
    const obj = objects.get(module2.path);
    assert(obj, 409, "RC_MODULE", "Modulo assente dal commit candidato: " + module2.path);
    return { ...module2, ...obj };
  });
  const critical = /* @__PURE__ */ new Map(), workspace5 = new Workspace(directory, signal);
  for (const file of profile.reviewPaths) {
    const obj = objects.get(file);
    assert(obj?.objectType === "blob", 409, "RC_REVIEW_PATH", "File critico assente dal candidato: " + file);
    const bytes = await workspace5.readOutput(file);
    assert(bytes.length <= 5e5 && !bytes.includes(0), 409, "RC_REVIEW_PATH", "La revisione del sorgente richiede un file di testo entro 500 KB.");
    const gitHash = (0, import_node_crypto7.createHash)(obj.objectId.length === 40 ? "sha1" : "sha256").update("blob " + bytes.length + "\0").update(bytes).digest("hex");
    assert(gitHash === obj.objectId, 409, "RC_REVIEW_CHANGED", "I byte del file critico differiscono dal commit candidato: " + file);
    critical.set(file, sha256(bytes));
  }
  return { modules, critical };
}

// src/resource-quarantine.ts
var import_node_path7 = __toESM(require("node:path"), 1);
var import_node_os5 = __toESM(require("node:os"), 1);
var import_promises7 = require("node:fs/promises");
async function canonicalLocal(candidate) {
  const missing = [];
  let current = candidate;
  for (; ; ) {
    try {
      return import_node_path7.default.join(await (0, import_promises7.realpath)(current), ...missing.reverse());
    } catch (error) {
      if (!["ENOENT", "ENOTDIR"].includes(String(error.code))) throw error;
      const parent = import_node_path7.default.dirname(current);
      if (parent === current) throw error;
      missing.push(import_node_path7.default.basename(current));
      current = parent;
    }
  }
}
async function canonicalWorkspaceResource(target, workspace5 = ".") {
  if (!import_node_path7.default.isAbsolute(target.workspaceRoot) || import_node_path7.default.isAbsolute(workspace5) || workspace5.includes("\\") || workspace5.includes("\0") || workspace5.split("/").includes("..")) {
    throw new Error("Invalid configured workspace resource.");
  }
  const root = import_node_path7.default.resolve(target.workspaceRoot), destination = import_node_path7.default.resolve(root, workspace5);
  if (destination !== root && !destination.startsWith(root.endsWith(import_node_path7.default.sep) ? root : root + import_node_path7.default.sep)) throw new Error("Workspace is outside the configured execution root.");
  const machineId = target.resourceMachineId ?? (target.kind === "local" ? `local:${import_node_os5.default.hostname()}` : `node:${target.nodeId}`);
  if (!machineId || machineId.length > 300 || /[\r\n\0]/u.test(machineId)) throw new Error("Invalid execution resource machine identity.");
  return { machineId, path: target.kind === "local" ? await canonicalLocal(destination) : import_node_path7.default.posix.normalize(destination) };
}
function workspaceResourcesOverlap(a, b) {
  if (a.machineId !== b.machineId) return false;
  const left = import_node_path7.default.posix.normalize(a.path), right = import_node_path7.default.posix.normalize(b.path);
  return left === right || left.startsWith(right === "/" ? "/" : right + "/") || right.startsWith(left === "/" ? "/" : left + "/");
}

// src/execution/task-worktree.ts
var objectId = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u;
var git2 = (cwd, args, signal) => runProcess(["git", "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "user.name=yed1z", "-c", "user.email=yed1z@localhost", ...args], { cwd, signal, timeoutMs: 6e4, onProcess: gitProcessRecorder.getStore() });
async function output(cwd, args, signal) {
  const result2 = await git2(cwd, args, signal);
  signal.throwIfAborted();
  assert(result2.ok && !result2.truncated, 409, "TASK_WORKTREE", "Git non ha completato l\u2019operazione sul checkout isolato: " + result2.output.slice(-1800));
  return result2.output.trim();
}
async function prepareTaskWorktree(target, sourceWorkspace, common, taskId, signal) {
  assert(target.kind === "local" && /^task_[a-f0-9]{32}$/u.test(taskId), 409, "TASK_WORKTREE", "Il coding parallelo richiede un target Git locale e un ID del coordinator.");
  const checkout = await workspaceRoot(target.workspaceRoot, common.workspace);
  assert(await repositoryIdentity(checkout, signal) === common.sourceRepository, 409, "TASK_REPOSITORY", "Il repository del candidato comune \xE8 cambiato.");
  assert(!await output(checkout, ["status", "--porcelain=v1", "--untracked-files=all"], signal), 409, "TASK_INTEGRATION_DIRTY", "Il candidato comune deve essere pulito prima di isolare nuovi writer.");
  const baseCommit = await output(checkout, ["rev-parse", "--verify", "HEAD"], signal);
  assert(objectId.test(baseCommit) && [common.baseCommit, common.candidateCommit].includes(baseCommit), 409, "TASK_BASE_CHANGED", "La base comune \xE8 cambiata fuori dal coordinator.");
  const managedId = "run_" + taskId.slice("task_".length);
  const info = await identifyWorktree(target, sourceWorkspace, managedId, signal);
  assert(info.sourceRepository === common.sourceRepository, 409, "TASK_REPOSITORY", "Il writer deve usare il repository della missione.");
  assert(info.baseCommit === common.baseCommit, 409, "TASK_BASE_CHANGED", "Il checkout di origine \xE8 avanzato: prepara una nuova missione sulla base corrente.");
  info.baseCommit = baseCommit;
  await ensureWorktree(target, sourceWorkspace, info, managedId, signal);
  return { ...info, managedId, state: "active", resource: await canonicalWorkspaceResource(target, info.workspace) };
}
async function captureTaskCandidate(target, info, signal) {
  const candidate = await createCandidate(target, info, info.managedId, signal);
  return { ...info, candidateCommit: candidate.commit, candidateRef: candidate.ref, changedFiles: candidate.files };
}
async function integrateTaskCandidate(target, common, task, taskId, signal) {
  assert(target.kind === "local" && task.sourceRepository === common.sourceRepository && task.candidateCommit && objectId.test(task.candidateCommit), 409, "TASK_CANDIDATE", "Candidato del writer non valido.");
  const checkout = await workspaceRoot(target.workspaceRoot, common.workspace);
  assert(await repositoryIdentity(checkout, signal) === common.sourceRepository, 409, "TASK_REPOSITORY", "Il repository del candidato comune \xE8 cambiato.");
  const expected = common.candidateCommit ?? common.baseCommit;
  const head = await output(checkout, ["rev-parse", "--verify", "HEAD"], signal);
  assert(head === expected, 409, "TASK_BASE_CHANGED", "La base comune \xE8 cambiata: integrazione rifiutata.");
  assert(!await output(checkout, ["status", "--porcelain=v1", "--untracked-files=all"], signal), 409, "TASK_INTEGRATION_DIRTY", "Modifiche esterne nel candidato comune: integrazione rifiutata.");
  const receipt = {
    taskId,
    baseCommit: task.baseCommit,
    candidateCommit: task.candidateCommit,
    previousCommit: head,
    state: "conflict",
    detail: "",
    createdAt: now()
  };
  const merge = await git2(checkout, ["merge-tree", "--write-tree", `--merge-base=${task.baseCommit}`, head, task.candidateCommit], signal);
  signal.throwIfAborted();
  if (merge.exitCode === 1 && !merge.timedOut && !merge.cancelled && !merge.truncated) {
    receipt.detail = merge.output.slice(0, 12e3);
    return receipt;
  }
  assert(merge.ok && !merge.truncated, 409, "TASK_INTEGRATION_UNSUPPORTED", "Il target non supporta l\u2019integrazione Git controllata. Mantieni i writer seriali.");
  const tree = merge.output.split("\n")[0].trim();
  assert(objectId.test(tree), 409, "TASK_CANDIDATE", "Git non ha restituito un albero di integrazione valido.");
  const commit = await output(checkout, ["commit-tree", tree, "-p", head, "-p", task.candidateCommit, "-m", `yed1z integrate ${taskId}`], signal);
  assert(objectId.test(commit), 409, "TASK_CANDIDATE", "Identit\xE0 del candidato integrato non valida.");
  assert(await output(checkout, ["rev-parse", "--verify", "HEAD"], signal) === head, 409, "TASK_BASE_CHANGED", "La base \xE8 avanzata durante la preparazione dell\u2019integrazione.");
  let changed = false;
  try {
    changed = true;
    await output(checkout, ["read-tree", "-u", "-m", head, commit], signal);
    await output(checkout, ["update-ref", "--no-deref", "HEAD", commit, head], signal);
  } catch (error) {
    if (changed) throw new AppError(409, "EXECUTION_UNCERTAIN", "Integrazione interrotta: riconcilia il candidato comune prima di continuare. " + String(error));
    throw error;
  }
  return { ...receipt, state: "integrated", integratedCommit: commit, detail: `Integrato ${task.candidateCommit} in ${commit}; revisione e test comuni ancora necessari.` };
}

// src/execution/types.ts
function isWorkspaceMutation(kind) {
  return [
    "prepare",
    "create-directory",
    "write",
    "command",
    "process",
    "verify",
    "deploy",
    "git-sync",
    "trash-workbench-entry",
    "worktree-prepare",
    "worktree-promote",
    "worktree-remove",
    "worktree-candidate",
    "worktree-prepare-writer",
    "worktree-capture-writer",
    "worktree-integrate-writer"
  ].includes(kind);
}

// src/execution/worktree-operation.ts
var isWorktreeOperation = (operation) => operation.kind.startsWith("worktree-");
async function executeWorktreeOperation(request, operation) {
  const { target, signal } = request;
  const workspace5 = request.workspace ?? ".";
  const idPattern = /^run_[a-f0-9]{32}$/u;
  const commit = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u;
  const validate = (info, runId, source) => {
    assert(info && typeof info.workspace === "string" && commit.test(info.baseCommit) && (!info.candidateCommit || commit.test(info.candidateCommit)) && /^[a-f0-9]{64}$/u.test(info.sourceRepository) && idPattern.test(runId), 400, "WORKTREE", "Identit\xE0 del worktree non valida.");
    if (source !== void 0) assert(worktreePath(source, runId) === info.workspace, 409, "WORKTREE", "Worktree esterno al repository della missione.");
    else assert(info.workspace === workspace5 && (workspace5 === worktreePath(".", runId) || workspace5.endsWith("/" + worktreePath(".", runId))), 409, "WORKTREE", "Worktree esterno al perimetro del runner.");
  };
  const dispatch = async () => {
    switch (operation.kind) {
      case "worktree-identify":
        return identifyWorktree(target, workspace5, operation.runId, signal);
      case "worktree-prepare":
      case "worktree-promote":
      case "worktree-remove":
      case "worktree-promoted-source":
      case "worktree-inspect-effect": {
        const { info, runId } = operation;
        validate(info, runId, workspace5);
        if (operation.kind === "worktree-prepare") return ensureWorktree(target, workspace5, info, runId, signal);
        if (operation.kind === "worktree-promote") return promoteCandidate(target, workspace5, info, runId, signal);
        if (operation.kind === "worktree-remove") return removeWorktree(target, workspace5, info, runId, signal);
        if (operation.kind === "worktree-promoted-source") return promotedSource(target, workspace5, info, signal);
        assert(operation.kind === "worktree-inspect-effect" && ["promotion", "cleanup"].includes(operation.effect), 400, "WORKTREE", "Tipo di verifica del worktree non valido.");
        return inspectWorktreeEffect(target, workspace5, info, runId, operation.effect, signal);
      }
      case "worktree-candidate":
      case "worktree-release-tree": {
        validate(operation.info, operation.runId);
        if (operation.kind === "worktree-candidate") return createCandidate(target, operation.info, operation.runId, signal);
        assert(Array.isArray(operation.profile?.reviewPaths) && operation.profile.reviewPaths.length <= 64 && Array.isArray(operation.profile?.modules) && operation.profile.modules.length <= 64, 400, "WORKTREE", "Profilo di revisione non valido.");
        const observed = await inspectReleaseTree(target, operation.info, operation.profile, signal);
        return { ...observed, critical: [...observed.critical] };
      }
      case "worktree-prepare-writer":
        validate(operation.common, operation.runId, workspace5);
        return prepareTaskWorktree(target, workspace5, operation.common, operation.taskId, signal);
      case "worktree-capture-writer":
        validate(operation.info, operation.info?.managedId);
        return captureTaskCandidate(target, operation.info, signal);
      case "worktree-integrate-writer": {
        validate(operation.common, operation.runId);
        assert(/^task_[a-f0-9]{32}$/u.test(operation.taskId) && operation.task?.managedId === "run_" + operation.taskId.slice(5) && commit.test(operation.task.baseCommit), 400, "WORKTREE", "Identit\xE0 del writer non valida.");
        return integrateTaskCandidate(target, operation.common, operation.task, operation.taskId, signal);
      }
      default:
        throw new AppError(400, "WORKTREE", "Operazione Git del workspace sconosciuta.");
    }
  };
  if (isWorkspaceMutation(operation.kind)) await request.assertWritable?.();
  const data = await gitProcessRecorder.run(request.recordProcess, dispatch);
  return { ok: true, output: "Operazione Git del workspace completata.", data, evidence: [] };
}

// src/execution/remote-git.ts
var import_promises9 = require("node:fs/promises");
var import_node_os6 = require("node:os");
var import_node_path9 = __toESM(require("node:path"), 1);

// src/execution/git-workspace.ts
var import_node_child_process4 = require("node:child_process");
var import_promises8 = require("node:fs/promises");
var import_node_path8 = __toESM(require("node:path"), 1);
var sha = /^[a-f0-9]{40,64}$/u;
async function git3(cwd, args, options) {
  options.signal.throwIfAborted();
  const auth = options.auth;
  const command = [
    "--no-optional-locks",
    "-c",
    "core.hooksPath=/dev/null",
    "-c",
    "core.fsmonitor=false",
    "-c",
    "submodule.recurse=false",
    "-c",
    "maintenance.auto=false",
    "-c",
    "gc.auto=0",
    "-c",
    "credential.helper=",
    "-c",
    "http.followRedirects=false",
    ...auth ? ["--config-env=http.extraHeader=YED1Z_GIT_HEADER"] : [],
    ...args
  ];
  return await new Promise((resolve, reject) => {
    const gated = !!options.onStart;
    const child = (0, import_node_child_process4.spawn)(
      gated ? process.execPath : "git",
      gated ? ["-e", GATED_PROCESS, JSON.stringify(["git", ...command])] : command,
      { cwd, shell: false, detached: true, stdio: ["ignore", "pipe", "pipe", "pipe"], env: {
        PATH: process.env.PATH,
        HOME: "/dev/null",
        LC_ALL: "C",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_ATTR_NOSYSTEM: "1",
        GIT_TERMINAL_PROMPT: "0",
        GIT_ALLOW_PROTOCOL: options.network ? "https:http" : "file",
        ...auth ? { YED1Z_GIT_HEADER: auth } : {}
      } }
    );
    let bytes = 0;
    const parts = [];
    const stop = () => {
      if (child.pid) try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
      }
    };
    const timer = setTimeout(stop, 6e4);
    options.signal.addEventListener("abort", stop, { once: true });
    const clean = () => {
      clearTimeout(timer);
      options.signal.removeEventListener("abort", stop);
    };
    const gate = child.stdio[3];
    gate.on("error", () => {
    });
    child.once("spawn", () => {
      try {
        if (options.signal.aborted || !child.pid) {
          gate.end();
          stop();
          return;
        }
        options.onStart?.(child.pid);
        gate.end(gated ? "execute" : void 0);
      } catch {
        gate.end();
        stop();
      }
    });
    child.stdout.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes <= 2e6) parts.push(chunk);
      else stop();
    });
    child.stderr.resume();
    child.once("error", () => {
      clean();
      reject(new AppError(502, "GIT_EXEC", "Git non disponibile sul coordinator."));
    });
    child.once("close", (code) => {
      clean();
      try {
        if (child.pid) options.onClose?.(child.pid);
      } catch (error) {
        reject(error);
        return;
      }
      resolve({ code: code ?? -1, out: Buffer.concat(parts).toString("utf8").trimEnd() });
    });
  });
}
async function checked(cwd, args, opts) {
  const result2 = await git3(cwd, args, opts);
  assert(result2.code === 0, 409, "GIT_COMMAND", "Operazione Git rifiutata. Controlla accesso al repository, ramo e stato della copia locale.");
  return result2.out;
}
function validBranch(value2) {
  const name = str(value2, "Ramo Git", 200);
  assert(
    /^[a-zA-Z0-9_][a-zA-Z0-9._/-]*$/u.test(name) && !name.includes("..") && !name.includes("//") && !name.split("/").some((part) => !part || part.startsWith(".") || part.endsWith(".lock") || part.endsWith(".")) && name !== "HEAD",
    400,
    "GIT_BRANCH",
    "Ramo Git non valido."
  );
  return name;
}
function endpoint(raw, origins) {
  const ssh = /^git@([a-zA-Z0-9.-]+):(.+)$/u.exec(raw);
  const input = ssh ? "https://" + ssh[1] + "/" + ssh[2] : raw;
  assert(/^https?:\/\//u.test(input) && !/[\\\s%?#]/u.test(input), 400, "GIT_URL", "Indica un repository HTTPS su un servizio Git abilitato.");
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new AppError(400, "GIT_URL", "Indirizzo repository non valido.");
  }
  assert(
    origins.includes(url.origin) && !url.username && !url.password && !url.search && !url.hash && /^\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/)+[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/u.test(url.pathname) && !input.split("/").some((p) => p === "." || p === ".."),
    400,
    "GIT_URL",
    "Repository non ammesso. Usa un host abilitato e un percorso organizzazione/repository senza credenziali."
  );
  return url.origin + url.pathname.replace(/\.git$/u, "") + ".git";
}
async function inspect(root, origins, signal) {
  const opts = { signal }, dot = await (0, import_promises8.lstat)(import_node_path8.default.join(root, ".git")).catch(() => void 0);
  if (!dot) return (await (0, import_promises8.readdir)(root)).length ? { state: "unavailable", reason: "not-repository" } : { state: "empty" };
  if (!dot.isDirectory()) return { state: "unavailable", reason: "linked-worktree" };
  const config = await git3(root, ["config", "--local", "--no-includes", "--name-only", "--list"], opts);
  if (config.code || config.out.split("\n").some((k) => !/^(?:core\.(?:repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks|autocrlf)|remote\.[^\s]+\.(?:url|fetch|pushurl)|branch\.[^\s]+\.(?:remote|merge|pushremote|description|vscode-merge-base)|user\.(?:name|email)|pull\.ff|push\.default|init\.defaultbranch)$/iu.test(k)))
    return { state: "unavailable", reason: "custom-git-config" };
  const raw = await git3(root, ["config", "--local", "--get", "remote.origin.url"], opts);
  let repository;
  if (raw.code === 0) {
    try {
      repository = endpoint(raw.out, origins);
    } catch {
    }
  }
  const pushUrls = await git3(root, ["config", "--local", "--get-all", "remote.origin.pushurl"], opts);
  const splitPushUrl = pushUrls.code === 0 && pushUrls.out.split("\n").some((raw2) => {
    try {
      return endpoint(raw2, origins) !== repository;
    } catch {
      return true;
    }
  });
  const branch = await git3(root, ["symbolic-ref", "--short", "-q", "HEAD"], opts);
  const rev = await git3(root, ["rev-parse", "--verify", "HEAD"], opts);
  const tracking = branch.code ? void 0 : await git3(root, ["rev-parse", "--verify", "refs/remotes/origin/" + validBranch(branch.out)], opts);
  const trackingHead = tracking && sha.test(tracking.out) ? tracking.out : void 0;
  const head = sha.test(rev.out) ? rev.out : void 0;
  const [files, recent, difference] = await Promise.all([
    checked(root, ["status", "--porcelain=v1", "--ignore-submodules=all"], opts),
    head ? git3(root, ["log", "-8", "--no-decorate", "--format=%H%x00%aI%x00%s", head, "--"], opts) : void 0,
    trackingHead && head ? git3(root, ["rev-list", "--left-right", "--count", head + "..." + trackingHead, "--"], opts) : void 0
  ]);
  const commits = recent?.code === 0 ? recent.out.split("\n").flatMap((row) => {
    const [id, date, subject] = row.split("\0");
    return id && date && sha.test(id) && Number.isFinite(Date.parse(date)) ? [{ id, date, subject: (subject ?? "").slice(0, 240) }] : [];
  }) : void 0;
  const counts = difference?.code === 0 && /^(\d+)\s+(\d+)$/u.exec(difference.out);
  return {
    state: "repository",
    repository,
    trackingHead,
    ...splitPushUrl ? { splitPushUrl: true } : {},
    branch: branch.code ? void 0 : branch.out,
    head,
    dirty: !!files,
    changedFiles: files ? files.split("\n").length : 0,
    recentCommits: commits,
    ...counts ? { ahead: Number(counts[1]), behind: Number(counts[2]) } : {}
  };
}

// src/execution/remote-git-types.ts
var isRemoteGit = (kind) => ["git-inspect", "git-observe", "git-sync"].includes(kind);
function gitIntent(operation) {
  const { auth: _secret, ...intent } = operation;
  return intent;
}

// src/execution/remote-git.ts
async function executeRemoteGit(request) {
  const op = request.operation, startedAt = now();
  assert(Array.isArray(op.origins) && op.origins.length <= 128 && op.origins.every((origin) => {
    try {
      const u = new URL(origin);
      return ["http:", "https:"].includes(u.protocol) && u.origin === origin;
    } catch {
      return false;
    }
  }), 400, "GIT_ORIGINS", "Host Git non validi.");
  const root = await workspaceRoot(request.target.workspaceRoot, request.workspace);
  const resource = await canonicalWorkspaceResource(request.target, request.workspace);
  const result2 = (data) => ({
    ok: true,
    output: "Git operation observed on execution target.",
    data,
    evidence: [{ kind: op.kind, targetId: request.target.id, workspace: request.workspace ?? ".", startedAt, finishedAt: now() }]
  });
  await request.assertReadable?.();
  if (op.kind === "git-inspect") return result2({ checkout: await inspect(root, op.origins, request.signal), resource });
  const repository = endpoint(op.repository, op.origins), branch = validBranch(op.branch);
  assert(op.auth === void 0 || typeof op.auth === "string" && op.auth.length <= 6e3 && /^Authorization: Basic [A-Za-z0-9+/]+={0,2}$/u.test(op.auth), 400, "GIT_AUTH", "Credenziale Git non valida.");
  const temp = await (0, import_promises9.mkdtemp)(import_node_path9.default.join((0, import_node_os6.tmpdir)(), "yed1z-git-account-"));
  const local = { signal: request.signal };
  const remote = { ...local, network: true, auth: op.auth };
  const observe = async () => {
    const head = (await checked(temp, ["ls-remote", "--heads", repository, "refs/heads/" + branch], remote)).split("	")[0];
    assert(!head || sha.test(head), 502, "GIT_REMOTE", "Identit\xE0 remota non valida.");
    return head;
  };
  try {
    await checked(temp, ["init", "--bare", "--template=", "."], local);
    const upstream = await observe();
    if (op.kind === "git-observe") return result2({ remoteHead: upstream, resource });
    assert(["clone", "fetch", "pull", "push"].includes(op.action) && typeof op.profileId === "string" && op.profileId.length <= 200 && typeof op.expectedHead === "string" && (!op.expectedHead || sha.test(op.expectedHead)) && typeof op.expectedRemoteHead === "string" && (!op.expectedRemoteHead || sha.test(op.expectedRemoteHead)) && sha.test(op.expected), 400, "GIT_REQUEST", "Intento Git non valido.");
    assert(op.action !== "fetch" || typeof op.expectedTrackingHead === "string" && (!op.expectedTrackingHead || sha.test(op.expectedTrackingHead)), 400, "GIT_REQUEST", "Riferimento Git osservato non valido.");
    const clone = op.action === "clone", checkout = await inspect(root, op.origins, request.signal);
    const consistent = async () => {
      const current = await inspect(root, op.origins, request.signal);
      assert(
        clone ? current.state === "empty" : current.state === "repository" && current.head === op.expectedHead && current.branch === branch && current.repository === repository && (op.action === "fetch" || !current.dirty) && (op.action !== "fetch" || (current.trackingHead ?? "") === op.expectedTrackingHead) && (op.action !== "push" || !current.splitPushUrl),
        409,
        "GIT_CHANGED",
        "Il checkout remoto \xE8 cambiato: ripeti la verifica."
      );
    };
    assert(clone ? !op.expectedHead && checkout.state === "empty" : checkout.head === op.expectedHead, 409, "GIT_CHANGED", "Il commit del target \xE8 cambiato.");
    assert(upstream === op.expectedRemoteHead && (op.action === "push" ? op.expected === op.expectedHead : op.expected === upstream), 409, "GIT_CHANGED", "Il ramo remoto \xE8 cambiato.");
    await consistent();
    if (upstream) {
      await checked(temp, ["fetch", "--no-tags", "--no-recurse-submodules", repository, "refs/heads/" + branch + ":refs/heads/" + branch], remote);
      assert(await checked(temp, ["rev-parse", "refs/heads/" + branch], local) === upstream, 409, "GIT_CHANGED", "Il ramo remoto \xE8 cambiato.");
    }
    if (!clone) {
      await checked(temp, ["fetch", "--no-tags", "--no-recurse-submodules", root, "HEAD:refs/yed1z/local"], local);
      assert(await checked(temp, ["rev-parse", "refs/yed1z/local"], local) === op.expectedHead, 409, "GIT_CHANGED", "Il commit locale \xE8 cambiato.");
      const before = op.action === "push" ? upstream : op.expectedHead;
      assert(op.action === "fetch" || !before || (await git3(temp, ["merge-base", "--is-ancestor", before, op.expected], local)).code === 0, 409, "GIT_DIVERGED", "\xC8 consentito solo il fast-forward.");
    }
    const allowed = await request.approve({
      kind: "write",
      title: "Git " + op.action,
      detail: JSON.stringify(gitIntent(op)),
      targetId: request.target.id,
      workspace: request.workspace ?? ".",
      digest: hash(JSON.stringify(gitIntent(op)))
    });
    if (!allowed) return { ok: false, denied: true, output: "Git operation not approved.", evidence: [] };
    await request.assertWritable?.();
    request.signal.throwIfAborted();
    await consistent();
    const processes = { onStart: (pid) => request.recordProcess?.({ pid, state: "started" }), onClose: (pid) => request.recordProcess?.({ pid, state: "closed" }) };
    if (op.action === "push") {
      await checked(temp, ["push", "--porcelain", "--force-with-lease=refs/heads/" + branch + ":" + upstream, repository, op.expected + ":refs/heads/" + branch], { ...remote, ...processes });
      assert(await observe() === op.expected, 409, "GIT_OBSERVATION", "Commit remoto da riconciliare.");
    } else if (op.action === "fetch") {
      await checked(root, ["fetch", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", temp, op.expected], { ...local, ...processes });
      await consistent();
      await checked(root, ["update-ref", "refs/remotes/origin/" + branch, op.expected, op.expectedTrackingHead || "0".repeat(op.expected.length)], { ...local, ...processes });
    } else if (clone) {
      await checked(root, ["clone", "--template=", "--no-hardlinks", "--single-branch", "--branch", branch, temp, "."], { ...local, ...processes });
      await checked(root, ["remote", "set-url", "origin", repository], { ...local, ...processes });
    } else {
      await checked(root, ["fetch", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", temp, op.expected], { ...local, ...processes });
      await consistent();
      await checked(root, ["merge", "--ff-only", "--no-edit", op.expected], { ...local, ...processes });
    }
    if (op.action !== "push") {
      const last = await inspect(root, op.origins, request.signal);
      assert(last.head === (op.action === "fetch" ? op.expectedHead : op.expected) && (op.action !== "fetch" || last.trackingHead === op.expected) && last.branch === branch && last.repository === repository && (op.action === "fetch" || !last.dirty), 409, "GIT_OBSERVATION", "Checkout da riconciliare.");
    }
    return result2({ head: op.expected, resource });
  } finally {
    await (0, import_promises9.rm)(temp, { recursive: true, force: true });
  }
}

// src/execution/workspace-scope.ts
var import_node_path10 = __toESM(require("node:path"), 1);
var import_promises10 = require("node:fs/promises");
function boundedWritePath(operation) {
  if (operation?.kind !== "write" && operation?.kind !== "create-directory" || operation.boundedPath !== true) return;
  const value2 = relativePath(operation.path);
  assert(
    import_node_path10.default.posix.normalize(value2) === value2 && value2 !== "." && !workbenchProtectedPath(value2),
    403,
    "WORKSPACE_PATH",
    "Scegli un file o una sottocartella nel workspace autorizzato."
  );
  return value2;
}
async function assertNarrowWorkspace(target, workspace5, operation) {
  if (target.workspaceSubdirectoriesOnly !== true) return;
  const leaf = boundedWritePath(operation);
  const resource = await canonicalWorkspaceResource(target, leaf ? import_node_path10.default.posix.join(workspace5 ?? ".", leaf) : workspace5);
  const root = target.kind === "local" ? await (0, import_promises10.realpath)(target.workspaceRoot) : import_node_path10.default.posix.normalize(target.workspaceRoot);
  assert(resource.path !== root && resource.path.startsWith(root === "/" ? "/" : root + "/"), 409, "WORKSPACE_SCOPE", "Seleziona una sottocartella del server: la root di navigazione non \xE8 un workspace modificabile.");
  if (target.runnerStateDirectory) {
    const protectedPath2 = target.kind === "local" ? await (0, import_promises10.realpath)(target.runnerStateDirectory).catch(() => import_node_path10.default.resolve(target.runnerStateDirectory)) : import_node_path10.default.posix.normalize(target.runnerStateDirectory);
    assert(!workspaceResourcesOverlap(resource, { machineId: resource.machineId, path: protectedPath2 }), 409, "RUNNER_STATE_PROTECTED", "La cartella si sovrappone al journal del nodo. Seleziona un progetto disgiunto.");
  }
}

// src/execution/local.ts
var import_promises13 = require("node:fs/promises");
var import_node_path13 = __toESM(require("node:path"), 1);

// src/execution/artifacts.ts
var import_node_crypto8 = require("node:crypto");
var import_node_fs4 = require("node:fs");
var import_promises11 = require("node:fs/promises");
var import_node_path11 = __toESM(require("node:path"), 1);
var import_node_os7 = __toESM(require("node:os"), 1);
var SKIP = /* @__PURE__ */ new Set([".git", "node_modules", ".venv", "venv", ".ssh", ".aws", ".azure", ".gnupg", ".cloudflared", ".codex", WORKTREE_DIRECTORY]);
function excluded(relative) {
  const parts = relative.split("/");
  return parts.some((part) => SKIP.has(part)) || protectedPath(parts.map((part) => ["dist", "build", ".next"].includes(part) ? "__build_output__" : part).join("/"));
}
async function collect(root, signal, destination) {
  const entries = [];
  let bytes = 0;
  async function visit(directory, depth) {
    signal.throwIfAborted();
    if (depth > 64) throw new Error("Artifact exceeds the maximum directory depth.");
    for (const name of (await (0, import_promises11.readdir)(directory)).sort()) {
      signal.throwIfAborted();
      const absolute = import_node_path11.default.join(directory, name), relative = import_node_path11.default.relative(root, absolute).split(import_node_path11.default.sep).join("/");
      if (excluded(relative)) continue;
      if (entries.length >= 3e4) throw new Error("Artifact exceeds the 30,000 entry limit.");
      const before = await (0, import_promises11.lstat)(absolute), copied = destination ? import_node_path11.default.join(destination, relative) : void 0;
      if (before.isSymbolicLink()) throw new Error(`Artifact contains a symbolic link (${relative}); materialize its intended content before verification.`);
      if (before.isDirectory()) {
        entries.push({ path: relative, kind: "directory" });
        if (copied) await (0, import_promises11.mkdir)(copied, { mode: 448 });
        await visit(absolute, depth + 1);
        continue;
      }
      if (!before.isFile()) throw new Error(`Artifact contains an unsupported entry (${relative}).`);
      bytes += before.size;
      if (bytes > 512 * 1024 * 1024) throw new Error("Artifact exceeds the 512 MiB snapshot limit.");
      const source = await (0, import_promises11.open)(absolute, import_node_fs4.constants.O_RDONLY | (import_node_fs4.constants.O_NOFOLLOW ?? 0));
      const output2 = copied ? await (0, import_promises11.open)(copied, import_node_fs4.constants.O_CREAT | import_node_fs4.constants.O_EXCL | import_node_fs4.constants.O_WRONLY, 384) : void 0;
      try {
        const opened = await source.stat();
        if (!opened.isFile() || opened.ino !== before.ino || opened.dev !== before.dev) throw new Error("Artifact changed while opening a file.");
        const digest3 = (0, import_node_crypto8.createHash)("sha256");
        let readBytes = 0;
        if (before.size) {
          for await (const raw of source.createReadStream({ autoClose: false, signal, end: before.size - 1 })) {
            const chunk = raw;
            digest3.update(chunk);
            readBytes += chunk.length;
            if (output2) {
              let offset = 0;
              while (offset < chunk.length) {
                const part = await output2.write(chunk, offset, chunk.length - offset);
                if (!part.bytesWritten) throw new Error("Artifact copy was incomplete.");
                offset += part.bytesWritten;
              }
            }
          }
        }
        const after = await (0, import_promises11.lstat)(absolute), descriptor = await source.stat();
        if (readBytes !== before.size || after.ino !== before.ino || after.dev !== before.dev || after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs || descriptor.ctimeMs !== before.ctimeMs || after.mode !== before.mode) {
          throw new Error("Artifact changed while its immutable snapshot was being prepared. Reverify.");
        }
        entries.push({ path: relative, kind: "file", sha256: digest3.digest("hex"), bytes: readBytes, executable: before.mode & 73 });
        if (output2) {
          await output2.sync();
          await output2.chmod(292 | before.mode & 73);
        }
      } finally {
        await source.close();
        await output2?.close();
      }
    }
  }
  await visit(root, 0);
  const digest2 = (0, import_node_crypto8.createHash)("sha256").update(JSON.stringify({ schema: 1, entries })).digest("hex");
  return { schema: 1, digest: digest2, entries, bytes };
}
async function artifactManifest(root, signal) {
  return collect(root, signal);
}
async function stageArtifact(root, signal) {
  const parent = await (0, import_promises11.mkdtemp)(import_node_path11.default.join(import_node_os7.default.tmpdir(), "yed1z-artifact-"));
  await (0, import_promises11.chmod)(parent, 448);
  const stagedRoot = import_node_path11.default.join(parent, "content"), manifestPath = import_node_path11.default.join(parent, "manifest.json");
  await (0, import_promises11.mkdir)(stagedRoot, { mode: 448 });
  const dispose = async () => {
    async function thaw(directory) {
      await (0, import_promises11.chmod)(directory, 448);
      for (const entry of await (0, import_promises11.readdir)(directory, { withFileTypes: true })) if (entry.isDirectory()) await thaw(import_node_path11.default.join(directory, entry.name));
    }
    await thaw(parent).catch(() => {
    });
    await (0, import_promises11.rm)(parent, { recursive: true, force: true });
  };
  try {
    const manifest = await collect(root, signal, stagedRoot);
    await (0, import_promises11.writeFile)(manifestPath, JSON.stringify(manifest, null, 2) + "\n", { flag: "wx", mode: 256 });
    for (const entry of manifest.entries.filter((entry2) => entry2.kind === "directory").reverse()) await (0, import_promises11.chmod)(import_node_path11.default.join(stagedRoot, entry.path), 365);
    await (0, import_promises11.chmod)(stagedRoot, 365);
    return { root: stagedRoot, manifestPath, manifest, dispose };
  } catch (error) {
    await dispose();
    throw error;
  }
}

// src/execution/local.ts
function recipe(request, id) {
  const value2 = request.target.commands.find((item) => item.id === id);
  if (!value2) throw new Error("Command recipe is not configured for this target.");
  return value2;
}
function recipeDigest(target, kind, recipeId) {
  const command = (key) => {
    const value2 = target.commands.find((item) => item.id === key);
    if (!value2) throw new Error("Command recipe is not configured for this target.");
    return [value2.id, value2.argv, value2.cwd ?? ".", value2.timeoutMs ?? 9e4, value2.verification === true];
  };
  if (kind === "verify") return sha256(JSON.stringify([target.id, target.workspaceRoot, command(recipeId)]));
  const deployment = target.deployments?.find((item) => item.id === recipeId);
  if (!deployment) throw new Error("Deployment recipe is not configured for this target.");
  const health = deployment.health;
  return sha256(JSON.stringify([target.id, target.workspaceRoot, deployment.id, deployment.verify.map(command), deployment.steps.map(command), deployment.rollback?.map(command) ?? [], health.url, health.expectedStatus ?? 200, health.expectedText, health.timeoutMs ?? 5e3, health.attempts ?? 3, deployment.artifact, health.version]));
}
async function runRecipe(request, workspace5, command, artifactEnvironment) {
  await request.assertWritable?.();
  let cwd;
  if (artifactEnvironment) {
    const relative = command.cwd ?? ".";
    if (import_node_path13.default.isAbsolute(relative) || relative.includes("\\") || relative.includes("\0") || relative.split("/").includes("..")) throw new Error("Deployment cwd must stay inside the artifact snapshot.");
    cwd = await (0, import_promises13.realpath)(import_node_path13.default.resolve(workspace5.root, relative));
    if (cwd !== workspace5.root && !cwd.startsWith(workspace5.root + import_node_path13.default.sep) || !(await (0, import_promises13.lstat)(cwd)).isDirectory()) throw new Error("Deployment cwd is outside the artifact snapshot.");
  } else cwd = await workspace5.resolve(command.cwd ?? ".");
  request.onEvent?.({ type: "execution", targetId: request.target.id, kind: command.verification ? "verify" : "command", message: command.label });
  const result2 = await runProcess(command.argv, { cwd, signal: request.signal, timeoutMs: command.timeoutMs, artifactEnvironment, onProcess: request.recordProcess });
  return { ok: result2.ok, output: result2.output, exitCode: result2.exitCode, evidence: [{ ...result2, output: void 0, terminal: terminalReceipt(command.argv, cwd, result2.output, result2.truncated, result2.exitCode), kind: command.verification ? "verification" : "command", targetId: request.target.id, workspace: request.workspace ?? ".", recipeId: command.id }] };
}
async function approval(request, kind, title, detail) {
  request.signal.throwIfAborted();
  const allowed = await request.approve({ kind, title, detail, targetId: request.target.id, workspace: request.workspace ?? ".", digest: sha256(detail) });
  request.signal.throwIfAborted();
  if (allowed) await request.assertWritable?.();
  return allowed === true;
}
function result(request, startedAt, output2, data) {
  return { ok: true, output: output2, data, evidence: [{ kind: request.operation.kind, targetId: request.target.id, workspace: request.workspace ?? ".", startedAt, finishedAt: (/* @__PURE__ */ new Date()).toISOString(), outputSha256: sha256(output2) }] };
}
function denied() {
  return { ok: false, denied: true, output: "Action denied. Do not retry it through another tool or target.", evidence: [] };
}
async function revision(workspace5) {
  const git4 = await runProcess(["git", "rev-parse", "--verify", "HEAD"], { cwd: workspace5.root, signal: workspace5.signal, timeoutMs: 3e3 }).catch(() => void 0);
  const gitCommit = git4?.ok && /^[0-9a-f]{40,64}$/u.test(git4.output.trim()) ? git4.output.trim() : void 0;
  const digest2 = sha256(JSON.stringify([gitCommit, await workspaceDigest(workspace5)]));
  return { digest: digest2, gitCommit, artifactDigest: (await artifactManifest(workspace5.root, workspace5.signal)).digest };
}
async function executeLocal(request) {
  if (request.target.workspaceSubdirectoriesOnly === true) {
    const previous = request.assertWritable;
    request = { ...request, assertWritable: async () => {
      await previous?.();
      await assertNarrowWorkspace(request.target, request.workspace, request.operation);
    } };
  }
  request.signal.throwIfAborted();
  const startedAt = (/* @__PURE__ */ new Date()).toISOString(), op = request.operation;
  if (op.kind === "command-capability") {
    await request.assertReadable?.();
    const available = await commandSandboxAvailable(request.signal);
    const data = available ? { commandSandbox: COMMAND_SANDBOX } : { reason: "Il runner richiede bwrap senza setuid e uno scope systemd utente con limiti memoria/processi/CPU verificabili." };
    return result(request, startedAt, available ? "Terminal sandbox verified." : data.reason, data);
  }
  if (isWorkspaceMutation(op.kind)) await request.assertWritable?.();
  if (isWorktreeOperation(op)) return executeWorktreeOperation(request, op);
  if (isRemoteGit(op.kind)) return executeRemoteGit(request);
  if (op.kind === "trash-workbench-entry") return executeWorkbenchTrash(request);
  if (isWorkbenchRead(op.kind)) return executeWorkbenchRead(request);
  if (op.kind === "telemetry") {
    const { collectLocalTelemetry: collectLocalTelemetry2 } = await Promise.resolve().then(() => (init_local_telemetry(), local_telemetry_exports));
    const data = await collectLocalTelemetry2(request.signal);
    return result(request, startedAt, JSON.stringify(data), data);
  }
  if (op.kind === "prepare") {
    if (!import_node_path13.default.isAbsolute(request.target.workspaceRoot)) throw new Error("Configured workspace root must be absolute.");
    const base = await (0, import_promises13.realpath)(request.target.workspaceRoot);
    if (!(await (0, import_promises13.lstat)(base)).isDirectory()) throw new Error("Configured workspace root must already be a directory.");
    const relative = request.workspace ?? ".", guard2 = new Workspace(base, request.signal), destination = await guard2.resolve(relative, true);
    const sameParent = async () => {
      if (op.parentIdentity === void 0) return true;
      if (relative === "." || !/^[a-f0-9]{64}$/u.test(op.parentIdentity)) return false;
      const parent = await guard2.resolve(import_node_path13.default.dirname(relative)).then((folder) => (0, import_promises13.lstat)(folder)).catch(() => void 0);
      return !!parent?.isDirectory() && directoryIdentity(parent) === op.parentIdentity;
    };
    const changed = () => ({ ok: false, output: "The parent folder changed. Reload the folder picker.", evidence: [] });
    if (!await sameParent()) return changed();
    let exists = false;
    try {
      const entry = await (0, import_promises13.lstat)(destination);
      if (!entry.isDirectory()) throw new Error("Project workspace is not a directory.");
      exists = true;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (exists) return result(request, startedAt, "Workspace already available.", { targetId: request.target.id, workspace: relative, created: false });
    const detail = `Target: ${request.target.id}
Create project workspace: ${relative}
The operator-configured parent must already exist.`;
    if (!await approval(request, "write", `Prepare workspace ${relative}`, detail)) return denied();
    if (!await sameParent()) return changed();
    await guard2.resolve(relative, true);
    await (0, import_promises13.mkdir)(destination, { recursive: op.parentIdentity === void 0, mode: 448 });
    await guard2.resolve(relative);
    return result(request, startedAt, "Project workspace prepared.", { targetId: request.target.id, workspace: relative, created: true });
  }
  const root = await workspaceRoot(request.target.workspaceRoot, request.workspace), workspace5 = new Workspace(root, request.signal);
  if (op.kind === "process") return executeControlledCommand(request, workspace5, op);
  if (op.kind === "inspect-terminal") {
    await request.assertReadable?.();
    request.signal.throwIfAborted();
    if (workbenchProtectedPath(root)) throw new Error("The workspace contains protected data.");
    if (op.inspection !== "directory" && op.inspection !== "disk-space") throw new Error("Workspace inspection is not supported.");
    const disk = op.inspection === "disk-space";
    if (process.platform !== "win32") {
      for (const bin of ["/usr/bin", "/bin"]) {
        const argv = disk ? [`${bin}/df`, "-h", "."] : [`${bin}/pwd`];
        const observed2 = await runProcess(argv, { cwd: root, signal: request.signal, timeoutMs: 5e3 }).catch((error) => {
          if (error.code !== "ENOENT") throw error;
        });
        if (observed2) {
          return { ok: observed2.ok, output: observed2.output, exitCode: observed2.exitCode, evidence: [{
            ...observed2,
            output: void 0,
            kind: op.kind,
            targetId: request.target.id,
            workspace: request.workspace ?? ".",
            terminal: terminalReceipt(argv, root, observed2.output, observed2.truncated, observed2.exitCode)
          }] };
        }
      }
    }
    const filesystem = disk ? await (0, import_promises13.statfs)(root, { bigint: true }) : void 0;
    request.signal.throwIfAborted();
    const availableBytes = filesystem && filesystem.bavail * filesystem.bsize;
    const totalBytes = filesystem && filesystem.blocks * filesystem.bsize;
    const format = (bytes) => (Number(bytes) / 1024 ** 3).toFixed(2);
    const output2 = availableBytes === void 0 || totalBytes === void 0 ? root : `${root}
${format(availableBytes)} GiB available of ${format(totalBytes)} GiB (${availableBytes} bytes available).`;
    const observed = result(request, startedAt, output2);
    const label = op.inspection === "directory" ? "Cartella di lavoro (sonda sistema)" : "Spazio disponibile (sonda sistema)";
    observed.evidence[0].terminal = terminalReceipt(label, root, output2, false);
    return observed;
  }
  if ((op.kind === "verify" || op.kind === "deploy") && op.expectedRecipeDigest && recipeDigest(request.target, op.kind, op.recipeId) !== op.expectedRecipeDigest) {
    return { ok: false, output: "The recipe installed on the runner differs from the verified definition.", evidence: [] };
  }
  if (op.kind === "snapshot") {
    const data = await revision(workspace5);
    return result(request, startedAt, `Workspace SHA256 ${data.digest}`, data);
  }
  if (op.kind === "list") {
    const data = await workspace5.list(op.directory);
    return result(request, startedAt, data.files.join("\n") + (data.truncated ? "\n[bounded listing truncated]" : ""), data);
  }
  if (op.kind === "read-output") {
    try {
      const bytes = await workspace5.readOutput(op.path);
      const sha2 = sha256(bytes);
      if (op.raw) return result(request, startedAt, "Delivery file read.", { encoding: "base64", content: bytes.toString("base64"), sha256: sha2 });
      const content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
      if (content.includes("\0") || bytes.length > MAX_FILE_BYTES) throw new Error("This coordinator supports text delivery only.");
      return result(request, startedAt, "Delivery file read.", { content, sha256: sha2 });
    } catch (error) {
      if (error.code === "ENOENT") return result(request, startedAt, "Delivery file absent.", { missing: true });
      throw error;
    }
  }
  if (op.kind === "read") {
    const content = await workspace5.read(op.path), lines = content.split("\n");
    const start = op.startLine ?? 1, end = op.endLine ?? start + 299;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start || end - start > 2e3) throw new Error("Invalid bounded line range.");
    const selected = lines.slice(start - 1, end).map((line, index) => `${start + index}: ${line}`).join("\n");
    const lastLine = Math.min(end, lines.length);
    const output2 = `SHA256 ${sha256(content)} \xB7 lines ${start}-${lastLine} / ${lines.length}
` + selected.slice(0, 96e3);
    return result(request, startedAt, output2, { sha256: sha256(content), totalLines: lines.length, firstLine: start, lastLine, completeLines: selected.length <= 96e3 });
  }
  if (op.kind === "search" || op.kind === "search-workbench-text") {
    if (typeof op.query !== "string" || !op.query || op.query.length > 2e3) throw new Error("Search requires 1\u20132000 literal characters.");
    await request.assertReadable?.();
    const directory = op.kind === "search" ? op.directory : op.path;
    const journal = request.target.runnerStateDirectory && import_node_path13.default.resolve(request.target.runnerStateDirectory);
    const excluded2 = op.kind === "search" ? void 0 : (relative) => {
      const location = import_node_path13.default.resolve(root, relative);
      return workbenchProtectedPath(relative) || !!journal && (location === journal || location.startsWith(journal + import_node_path13.default.sep));
    };
    if (excluded2 && (workbenchProtectedPath(root) || excluded2(directory ?? "."))) throw new Error("Protected workspace path.");
    const listing = await workspace5.list(directory, excluded2), matches = [];
    for (const file of listing.files) {
      request.signal.throwIfAborted();
      try {
        for (const [index, line] of (await workspace5.read(file)).split("\n").entries()) {
          if (line.includes(op.query)) matches.push(`${file}:${index + 1}: ${line.slice(0, 600)}`);
          if (matches.length >= 100) break;
        }
      } catch (error) {
        request.signal.throwIfAborted();
      }
      if (matches.length >= 100) break;
    }
    await request.assertReadable?.();
    const truncated = listing.truncated || matches.length >= 100;
    const output2 = matches.join("\n") || "No matches in the bounded scan.";
    return result(request, startedAt, output2 + (truncated ? "\n[Search truncated]" : ""), { matches: matches.length, bounded: true, truncated });
  }
  if (op.kind === "create-directory") {
    let destination;
    let parent;
    try {
      destination = await workspace5.resolve(op.path, true);
      if (destination === root) throw new Error("Choose a directory below the workspace root.");
      parent = await (0, import_promises13.lstat)(await workspace5.resolve(import_node_path13.default.dirname(op.path)));
      if (!parent.isDirectory()) throw new Error("The parent directory must already exist.");
      const current = await (0, import_promises13.lstat)(destination).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
      if (current) {
        if (!current.isDirectory()) throw new Error("That path is already occupied by another filesystem entry.");
        return result(request, startedAt, `Directory already exists: ${destination}`, { path: op.path, directory: destination, created: false });
      }
    } catch (error) {
      return { ok: false, output: error instanceof Error ? error.message : "Invalid directory path.", evidence: [] };
    }
    const detail = `Target: ${request.target.id}
Workspace: ${request.workspace ?? "."}
Create directory: ${destination}`;
    if (!await approval(request, "write", `Crea cartella ${op.path}`, detail)) return denied();
    const approvedDestination = await workspace5.resolve(op.path, true);
    const currentParent = await (0, import_promises13.lstat)(import_node_path13.default.dirname(approvedDestination));
    if (approvedDestination !== destination || parent.dev !== currentParent.dev || parent.ino !== currentParent.ino) throw new Error("Directory path changed during approval.");
    await (0, import_promises13.mkdir)(destination, { mode: 448 });
    if (!(await (0, import_promises13.lstat)(await workspace5.resolve(op.path))).isDirectory()) throw new Error("Cannot confirm the created directory.");
    return result(request, startedAt, `Directory created: ${destination}`, { path: op.path, directory: destination, created: true });
  }
  if (op.kind === "write") {
    if (typeof op.content !== "string" || Buffer.byteLength(op.content) > MAX_FILE_BYTES || op.content.includes("\0")) throw new Error("Text file exceeds 500 KB or is invalid.");
    await workspace5.resolve(op.path, true);
    let before;
    try {
      before = await workspace5.read(op.path);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (before !== void 0 && op.expectedSha256 === void 0) throw new Error("Modifying an existing file requires expectedSha256 from read_file.");
    if (op.expectedSha256 !== void 0 && op.expectedSha256 !== sha256(before ?? "")) throw new Error("File hash changed. Read the current file before editing.");
    if (before === op.content) return result(request, startedAt, "No change needed.");
    const detail = `Target: ${request.target.id}
Workspace: ${request.workspace ?? "."}
File: ${op.path}

--- Before
${before ?? "(new file)"}

+++ After
${op.content}`;
    if (!await approval(request, "write", `Write ${op.path}`, detail)) return denied();
    await workspace5.write(op.path, op.content, before);
    const saved = result(request, startedAt, `Saved ${op.path}; SHA256 ${sha256(op.content)}`, { beforeSha256: before === void 0 ? null : sha256(before), sha256: sha256(op.content) });
    const savedPath = import_node_path13.default.posix.normalize(op.path);
    saved.evidence[0].patch = writePatch(savedPath, before, op.content);
    return { ...saved, changedFiles: [savedPath] };
  }
  if (op.kind === "command" || op.kind === "verify") {
    const command = recipe(request, op.recipeId);
    if (op.kind === "verify" && command.verification !== true) throw new Error("This recipe is not an operator-defined verification.");
    if (op.kind === "command" && !await approval(request, "command", command.label, `Target: ${request.target.id}
Workspace: ${request.workspace ?? "."}
Recipe: ${command.id}
Argv: ${JSON.stringify(command.argv)}
Directory: ${command.cwd ?? "."}`)) return denied();
    if (op.kind === "command" && (op.captureOutputs || op.observeChanges)) {
      const previous = previousTextSnapshot();
      const snapshot = async (before2 = false) => {
        const preview = before2 ? previous : void 0;
        const files = /* @__PURE__ */ new Map();
        if (op.captureOutputs) {
          await workspaceDigest(workspace5, files, preview);
        } else {
          const bounded = new Workspace(root, AbortSignal.any([request.signal, AbortSignal.timeout(1e3)]));
          try {
            await workspaceDigest(bounded, files, { ...preview, exclude: workbenchProtectedPath });
          } catch {
            request.signal.throwIfAborted();
            return;
          }
        }
        return files;
      };
      const before = await snapshot(true);
      const outcome = await runRecipe(request, workspace5, command);
      if (!before || request.signal.aborted || outcome.evidence.some((entry) => entry.timedOut || entry.cancelled)) return outcome;
      const after = await snapshot().catch((error) => {
        if (outcome.ok) throw error;
        request.signal.throwIfAborted();
        return void 0;
      });
      if (!after) return outcome;
      const observed = compareFileSnapshots(before, after);
      if (op.captureOutputs && observed.length > 256 && outcome.ok)
        throw new Error("La ricetta ha modificato pi\xF9 di 256 file. Ispeziona il workspace prima di proseguire.");
      const fileChanges = observed.slice(0, 256);
      const commandReceipt = outcome.evidence[0];
      const patches = await observedPatches(workspace5, previous.texts, fileChanges, {
        targetId: commandReceipt.targetId,
        workspace: commandReceipt.workspace,
        startedAt: commandReceipt.startedAt,
        finishedAt: commandReceipt.finishedAt
      });
      return { ...outcome, evidence: [...outcome.evidence, ...patches], changedFiles: fileChanges.map((change) => change.path), data: {
        fileChanges,
        ...observed.length > fileChanges.length ? { fileChangesTruncated: true } : {}
      } };
    }
    return await runRecipe(request, workspace5, command);
  }
  if (op.kind === "deploy") {
    const deployment = request.target.deployments?.find((item) => item.id === op.recipeId);
    if (!deployment) throw new Error("Deployment recipe is not configured.");
    return await deploy(request, workspace5, deployment, startedAt);
  }
  throw new Error("Unsupported operation.");
}
function validateHealthVersion(deployment) {
  const version = deployment.health.version;
  if (!version || Boolean(version.header) === Boolean(version.jsonField)) throw new Error("Deployment health requires exactly one artifact version header or JSON field. Upgrade the recipe before deploying.");
  if (version.header && !/^[a-zA-Z0-9-]{1,100}$/u.test(version.header)) throw new Error("Invalid deployment version header.");
  if (version.jsonField && (!/^[a-zA-Z0-9_.-]{1,200}$/u.test(version.jsonField) || version.jsonField.split(".").some((part) => ["__proto__", "prototype", "constructor"].includes(part)))) throw new Error("Invalid deployment version JSON field.");
}
async function checkHealth(request, deployment, expectedArtifactDigest, once = false) {
  const health = deployment.health, url = new URL(health.url);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.hash) throw new Error("Invalid operator-configured health URL.");
  const attempts = once ? 1 : Math.max(1, Math.min(10, health.attempts ?? 3));
  let status, detail = "", artifactDigest;
  for (let i = 0; i < attempts; i++) {
    request.signal.throwIfAborted();
    artifactDigest = void 0;
    try {
      const response = await fetch(url, { redirect: "error", signal: AbortSignal.any([request.signal, AbortSignal.timeout(Math.max(100, Math.min(3e4, health.timeoutMs ?? 5e3)))]) });
      status = response.status;
      let text = "";
      if (response.body && (health.expectedText || health.version?.jsonField)) {
        const reader = response.body.getReader(), decoder = new TextDecoder();
        let bytes = 0;
        try {
          while (true) {
            const part = await reader.read();
            if (part.done) break;
            bytes += part.value.byteLength;
            if (bytes > 1e6) throw new Error("Health response too large.");
            text += decoder.decode(part.value, { stream: true });
          }
          text += decoder.decode();
        } finally {
          await reader.cancel().catch(() => {
          });
        }
      } else await response.body?.cancel();
      let reported = health.version?.header ? response.headers.get(health.version.header) : void 0;
      if (health.version?.jsonField) {
        let value2 = JSON.parse(text);
        for (const key of health.version.jsonField.split(".")) value2 = value2 && typeof value2 === "object" && Object.prototype.hasOwnProperty.call(value2, key) ? value2[key] : void 0;
        reported = value2;
      }
      artifactDigest = typeof reported === "string" && /^[a-f0-9]{64}$/u.test(reported) ? reported : void 0;
      const matchesText = !health.expectedText || text.includes(health.expectedText);
      const matchesVersion = Boolean(artifactDigest) && (!expectedArtifactDigest || artifactDigest === expectedArtifactDigest);
      if (status === (health.expectedStatus ?? 200) && matchesText && matchesVersion) return { ok: true, status, artifactDigest, output: `Health verified: HTTP ${status}; artifact SHA256 ${artifactDigest}.` };
      detail = `Health mismatch: HTTP ${status}${!matchesText ? ", expected text absent" : ""}${!matchesVersion ? ", artifact identity absent or different" : ""}.`;
    } catch (error) {
      request.signal.throwIfAborted();
      detail = `Health check failed: ${error instanceof Error ? error.message : "request error"}`;
    }
    if (i + 1 < attempts) await new Promise((resolve, reject) => {
      const timer = setTimeout(done, 300);
      function done() {
        request.signal.removeEventListener("abort", abort);
        resolve();
      }
      function abort() {
        clearTimeout(timer);
        request.signal.removeEventListener("abort", abort);
        reject(request.signal.reason);
      }
      request.signal.addEventListener("abort", abort, { once: true });
      if (request.signal.aborted) abort();
    });
  }
  return { ok: false, status, output: detail, artifactDigest };
}
async function releaseStep(request, workspace5, _deployment, phase, recipeId, index, environment) {
  const step = { id: `${phase}:${index}:${recipeId}`, phase, recipeId, state: "running", startedAt: (/* @__PURE__ */ new Date()).toISOString() };
  await request.assertWritable?.();
  await request.recordStep?.(step);
  try {
    const result2 = await runRecipe(request, workspace5, recipe(request, recipeId), environment);
    for (const evidence of result2.evidence) {
      evidence.stepId = step.id;
      evidence.operationId = request.operationId;
      evidence.artifactDigest = environment.YED1Z_ARTIFACT_DIGEST;
    }
    step.state = result2.evidence.some((item) => item.cancelled || item.timedOut) ? "uncertain" : result2.ok ? "succeeded" : "failed";
    step.finishedAt = (/* @__PURE__ */ new Date()).toISOString();
    step.evidence = result2.evidence;
    await request.recordStep?.(step);
    return result2;
  } catch (error) {
    step.state = "uncertain";
    step.finishedAt = (/* @__PURE__ */ new Date()).toISOString();
    await request.recordStep?.(step);
    throw Object.assign(new Error(`Release step ${step.id} has an uncertain outcome: ${error instanceof Error ? error.message : "execution error"}`), { code: "EXECUTION_UNCERTAIN" });
  }
}
async function deploy(request, workspace5, deployment, startedAt) {
  if (!deployment.verify.length || !deployment.steps.length) throw new Error("A deployment requires verification and deployment steps.");
  if (deployment.artifact?.mode !== "snapshot") throw new Error('Deployment recipe must select artifact.mode="snapshot" and consume the approved artifact from its working directory.');
  validateHealthVersion(deployment);
  const operation = request.operation.kind === "deploy" ? request.operation : void 0;
  if (operation?.expectedWorkspaceDigest && !operation.expectedArtifactDigest) throw new Error("The old verification receipt has no artifact identity. Reverify with the RC2 runner before deploying.");
  if (operation?.expectedArtifactDigest && !/^[a-f0-9]{64}$/u.test(operation.expectedArtifactDigest)) throw new Error("Invalid approved artifact digest.");
  for (const id of deployment.verify) if (!recipe(request, id).verification) throw new Error("Deployment verification recipes must be explicitly marked verification.");
  for (const id of [...deployment.steps, ...deployment.rollback ?? []]) recipe(request, id);
  const evidence = [], output2 = [];
  const before = await revision(workspace5);
  if (operation?.expectedWorkspaceDigest && before.digest !== operation.expectedWorkspaceDigest || operation?.expectedArtifactDigest && before.artifactDigest !== operation.expectedArtifactDigest) {
    return { ok: false, output: "Source or compiled artifact changed after verification. Reverify the candidate before releasing.", evidence };
  }
  for (const id of deployment.verify) {
    const verified = await runRecipe(request, workspace5, recipe(request, id));
    evidence.push(...verified.evidence);
    output2.push(`[verify ${id}]
${verified.output}`);
    if (!verified.ok) return { ok: false, output: output2.join("\n"), evidence };
  }
  const source = await revision(workspace5);
  if (operation?.expectedWorkspaceDigest && source.digest !== operation.expectedWorkspaceDigest || operation?.expectedArtifactDigest && source.artifactDigest !== operation.expectedArtifactDigest) {
    return { ok: false, output: "Verification rebuilt a different source or artifact. A new verification receipt and approval are required.", evidence };
  }
  const staged = await stageArtifact(workspace5.root, request.signal);
  let effectDispatched = false;
  try {
    if (staged.manifest.digest !== source.artifactDigest) return { ok: false, output: "Artifact changed while staging. No deployment step ran.", evidence };
    const previous = await checkHealth(request, deployment, void 0, true);
    const previousArtifactDigest = previous.ok ? previous.artifactDigest : void 0;
    const detail = `Target: ${request.target.id}
Workspace: ${request.workspace ?? "."}
Release: ${deployment.label}
Source SHA256: ${source.digest}
Artifact SHA256: ${staged.manifest.digest}
Files: ${staged.manifest.entries.filter((entry) => entry.kind === "file").length}; bytes: ${staged.manifest.bytes}
Previous running artifact: ${previousArtifactDigest ?? "not attested"}
Verification passed: ${deployment.verify.join(", ")}
Steps: ${deployment.steps.map((id) => JSON.stringify(recipe(request, id).argv)).join("\n")}
Health: ${deployment.health.url}
Rollback on failure: ${(deployment.rollback ?? []).join(", ") || "not configured"}
Deployment commands consume the frozen artifact snapshot, not the mutable checkout.`;
    if (!await approval(request, "deployment", `Deploy ${deployment.label}`, detail)) return { ...denied(), evidence };
    const current = await revision(workspace5);
    if (current.digest !== source.digest || current.artifactDigest !== staged.manifest.digest) return { ok: false, output: "Source or compiled artifact changed during release approval. No deployment step ran.", evidence };
    const environment = {
      YED1Z_ARTIFACT_ROOT: staged.root,
      YED1Z_ARTIFACT_DIGEST: staged.manifest.digest,
      YED1Z_ARTIFACT_MANIFEST: staged.manifestPath,
      YED1Z_PREVIOUS_ARTIFACT_DIGEST: previousArtifactDigest ?? ""
    };
    const frozen = new Workspace(staged.root, request.signal);
    let ok = true, health, rollbackHealth;
    let rollback = "not-needed";
    for (const [index, id] of deployment.steps.entries()) {
      if ((await artifactManifest(staged.root, request.signal)).digest !== staged.manifest.digest) throw Object.assign(new Error("A deployment recipe modified its immutable artifact input."), { code: "EXECUTION_UNCERTAIN" });
      effectDispatched = true;
      const step = await releaseStep(request, frozen, deployment, "deploy", id, index, environment);
      evidence.push(...step.evidence);
      output2.push(`[deploy ${id}]
${step.output}`);
      if (step.evidence.some((item) => item.cancelled || item.timedOut)) return { ok: false, output: output2.join("\n") + "\nRelease interrupted; reconcile termination before rollback or retry.", evidence };
      if (!step.ok) {
        ok = false;
        break;
      }
    }
    if ((await artifactManifest(staged.root, request.signal)).digest !== staged.manifest.digest) throw Object.assign(new Error("A deployment recipe modified its immutable artifact input."), { code: "EXECUTION_UNCERTAIN" });
    if (ok) {
      health = await checkHealth(request, deployment, staged.manifest.digest);
      ok = health.ok;
      output2.push(health.output);
    }
    if (!ok) {
      rollback = deployment.rollback?.length ? "unverified" : "not-configured";
      const cleanupSignal = AbortSignal.timeout(9e4), cleanup = { ...request, signal: cleanupSignal };
      let stepsOk = true;
      for (const [index, id] of (deployment.rollback ?? []).entries()) {
        const step = await releaseStep(cleanup, new Workspace(staged.root, cleanupSignal), deployment, "rollback", id, index, environment);
        evidence.push(...step.evidence);
        output2.push(`[rollback ${id}]
${step.output}`);
        if (!step.ok) stepsOk = false;
        if (step.evidence.some((item) => item.cancelled || item.timedOut)) break;
      }
      if (deployment.rollback?.length && stepsOk) {
        if (previousArtifactDigest) {
          rollbackHealth = await checkHealth(cleanup, deployment, previousArtifactDigest);
          output2.push(`[rollback health]
${rollbackHealth.output}`);
          rollback = rollbackHealth.ok ? "succeeded" : "failed";
        } else output2.push("Rollback commands completed, but the previous artifact identity was unknown; restoration is not attested.");
      } else if (deployment.rollback?.length) rollback = "failed";
    }
    evidence.push({
      kind: "deployment",
      targetId: request.target.id,
      workspace: request.workspace ?? ".",
      recipeId: deployment.id,
      startedAt,
      finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
      healthStatus: health?.status,
      healthUrl: deployment.health.url,
      rollback,
      cancelled: request.signal.aborted,
      artifactDigest: staged.manifest.digest,
      sourceDigest: source.digest,
      healthArtifactDigest: health?.artifactDigest,
      previousArtifactDigest,
      rollbackArtifactDigest: rollbackHealth?.artifactDigest,
      operationId: request.operationId
    });
    return { ok, output: output2.join("\n").slice(-96e3), evidence, data: { artifact: staged.manifest, source, previousArtifactDigest } };
  } catch (error) {
    if (effectDispatched) throw Object.assign(new Error(`Deployment outcome requires reconciliation: ${error instanceof Error ? error.message : "interrupted"}`), { code: "EXECUTION_UNCERTAIN" });
    throw error;
  } finally {
    await staged.dispose();
  }
}

// src/execution/editor-native-command.ts
var import_node_child_process6 = require("node:child_process");
var import_node_crypto9 = require("node:crypto");
var import_node_fs5 = require("node:fs");
var import_promises14 = require("node:fs/promises");
var import_node_os9 = require("node:os");
var import_node_path14 = __toESM(require("node:path"), 1);
var import_promises15 = require("node:timers/promises");
var windows = process.platform === "win32";
var system32 = () => import_node_path14.default.join(process.env.SystemRoot || process.env.SYSTEMROOT || "C:\\Windows", "System32");
var searchPath = () => process.env.PATH ?? (windows ? process.env.Path : void 0) ?? "";
async function executableFile(candidate) {
  if (!import_node_path14.default.isAbsolute(candidate) || windows && !/^[a-z]:\\.*\.exe$/iu.test(candidate)) return;
  try {
    const file = await (0, import_promises14.realpath)(candidate);
    if (!(await (0, import_promises14.lstat)(file)).isFile() || windows && !/^[a-z]:\\.*\.exe$/iu.test(file)) return;
    await (0, import_promises14.access)(file, import_node_fs5.constants.X_OK);
    return file;
  } catch {
    return;
  }
}
async function editorNativeShell() {
  if (windows) {
    const pwsh = import_node_path14.default.join(process.env.ProgramW6432 || process.env.ProgramFiles || "C:\\Program Files", "PowerShell", "7", "pwsh.exe");
    return await executableFile(pwsh) ?? executableFile(import_node_path14.default.join(system32(), "WindowsPowerShell", "v1.0", "powershell.exe"));
  }
  if (process.platform === "darwin") return executableFile("/bin/zsh");
  if (process.platform === "linux") return executableFile("/bin/bash");
}
async function resolveExecutable(name, cwd, shell) {
  const binary = windows && !/\.exe$/iu.test(name) ? name + ".exe" : name;
  if (windows && /^[a-z]:[^\\/]|^\\\\|\.cmd$|\.bat$/iu.test(name)) {
    throw new AppError(400, "COMMAND_EXECUTABLE", "Usa un eseguibile locale. Per gli script specifica PowerShell e i suoi argomenti.");
  }
  const explicit = import_node_path14.default.isAbsolute(binary) || binary.includes("/") || windows && binary.includes("\\");
  const candidates = explicit ? [import_node_path14.default.resolve(cwd, binary)] : searchPath().split(import_node_path14.default.delimiter).filter(import_node_path14.default.isAbsolute).map((folder) => import_node_path14.default.join(folder, binary));
  if (!explicit) {
    if (binary.toLowerCase() === import_node_path14.default.basename(shell).toLowerCase()) candidates.unshift(shell);
    if (windows && binary.toLowerCase() === "powershell.exe")
      candidates.unshift(import_node_path14.default.join(system32(), "WindowsPowerShell", "v1.0", "powershell.exe"));
  }
  for (const candidate of candidates) {
    const file = await executableFile(candidate);
    if (file) return file;
  }
  throw new AppError(409, "COMMAND_EXECUTABLE", "Eseguibile non trovato sul computer che ospita VS Code. Per un comando interno usa la shell indicata.");
}
async function stopGroup(pid) {
  try {
    process.kill(-pid, "SIGTERM");
    for (let attempt = 1; attempt <= 60; attempt++) {
      await (0, import_promises15.setTimeout)(25);
      process.kill(-pid, attempt === 20 ? "SIGKILL" : 0);
    }
  } catch (error) {
    return error.code === "ESRCH";
  }
  return false;
}
async function runNativeProcess(argv, cwd, timeoutMs, signal) {
  const env6 = cleanEnvironment();
  const taskkill = windows ? await executableFile(import_node_path14.default.join(system32(), "taskkill.exe")) : void 0;
  if (windows) {
    assert(taskkill, 409, "COMMAND_EXECUTABLE", "Impossibile verificare il controllo dei processi di Windows.");
    env6.PATH = searchPath();
    env6.SystemRoot = import_node_path14.default.dirname(system32());
    for (const key of ["USERPROFILE", "USERNAME", "APPDATA", "LOCALAPPDATA", "ProgramFiles", "ProgramFiles(x86)", "ProgramData", "TEMP", "TMP", "WINDIR"]) {
      if (process.env[key]) env6[key] = process.env[key];
    }
  }
  signal.throwIfAborted();
  const startedAt = (/* @__PURE__ */ new Date()).toISOString();
  const child = (0, import_node_child_process6.spawn)(argv[0], argv.slice(1), { cwd, env: env6, shell: false, detached: !windows, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  const hash2 = (0, import_node_crypto9.createHash)("sha256");
  let output2 = Buffer.alloc(0), bytes = 0;
  const append = (chunk) => {
    bytes += chunk.length;
    hash2.update(chunk);
    output2 = Buffer.concat([output2, chunk]).subarray(-96e3);
  };
  child.stdout.on("data", append);
  child.stderr.on("data", append);
  const closed = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", () => resolve("closed"));
  });
  let interrupt;
  const interruption = new Promise((resolve) => {
    interrupt = resolve;
  });
  const cancel = () => interrupt("cancel");
  const timer = setTimeout(() => interrupt("timeout"), timeoutMs);
  signal.addEventListener("abort", cancel, { once: true });
  if (signal.aborted) cancel();
  const outcome = await Promise.race([closed, interruption]).finally(() => {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  });
  const timedOut = outcome === "timeout", cancelled = outcome === "cancel";
  let nativeStopConfirmed;
  if (timedOut || cancelled) {
    const pid = child.pid;
    let stopped = false;
    if (pid && child.exitCode === null && child.signalCode === null) {
      stopped = taskkill ? await new Promise((resolve) => {
        (0, import_node_child_process6.execFile)(
          taskkill,
          ["/PID", String(pid), "/T", "/F"],
          { cwd: import_node_path14.default.dirname(taskkill), env: env6, windowsHide: true, timeout: 5e3 },
          (error) => resolve(!error)
        );
      }) : await stopGroup(pid);
      if (!stopped && child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    }
    const drained = await Promise.race([closed.catch(() => false), (0, import_promises15.setTimeout)(1e3, false, { ref: false })]);
    nativeStopConfirmed = stopped && drained === "closed" && (child.exitCode !== null || child.signalCode !== null);
    if (!drained) {
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
    }
  }
  const exitCode = child.exitCode;
  return {
    ok: exitCode === 0 && !timedOut && !cancelled,
    output: output2.toString("utf8"),
    exitCode,
    signal: child.signalCode,
    timedOut,
    cancelled,
    ...nativeStopConfirmed === void 0 ? {} : { nativeStopConfirmed },
    truncated: bytes > output2.length || timedOut || cancelled,
    outputSha256: hash2.digest("hex"),
    startedAt,
    finishedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
async function binaryIdentity(file) {
  const entry = await (0, import_promises14.lstat)(file);
  return sha256(JSON.stringify([file, entry.dev, entry.ino, entry.size, entry.ctimeMs, entry.mtimeMs]));
}
async function executeEditorNativeCommand(request, shell) {
  const { operation: op, operationId, target, signal, workspace: relative = "." } = request;
  assert(
    op.kind === "process" && typeof operationId === "string" && operationId.trim() && target.kind === "local" && target.id.startsWith("editor:") && request.assertWritable,
    403,
    "EDITOR_JOB",
    "Comando privo di una sessione e di un\u2019operazione autorizzabili."
  );
  validateProposedProcess(op);
  const args = [...op.args], timeoutMs = op.timeoutMs ?? 9e4;
  assert(
    ![op.executable, ...args, op.cwd ?? ""].some((text) => /[\u202a-\u202e\u2066-\u2069]/u.test(text)),
    400,
    "COMMAND_ARGUMENTS",
    "Rimuovi i controlli invisibili della direzione del testo dal comando."
  );
  const directory = windows ? op.cwd?.replaceAll("\\", "/") : op.cwd;
  assert(
    !directory || !/[\x00-\x1f\x7f:]/u.test(directory) && !workbenchProtectedPath(directory),
    403,
    "COMMAND_DIRECTORY",
    "Seleziona una cartella di lavoro valida."
  );
  const inspect2 = async () => {
    signal.throwIfAborted();
    await request.assertWritable();
    assert(shell && shell === await editorNativeShell(), 409, "EDITOR_SHELL", "La shell disponibile sul PC \xE8 cambiata. Ricollega VS Code.");
    const root2 = await workspaceRoot(target.workspaceRoot, relative);
    assert(
      !workbenchProtectedPath(root2) && (!target.workspaceSubdirectoriesOnly || root2 !== await (0, import_promises14.realpath)(target.workspaceRoot)),
      403,
      "WORKSPACE_SCOPE",
      "Scegli una cartella di lavoro sul PC."
    );
    const cwd2 = await new Workspace(root2, signal).resolve(directory ?? ".");
    const folder = await (0, import_promises14.lstat)(cwd2);
    assert(
      folder.isDirectory() && await (0, import_promises14.realpath)(cwd2) === cwd2 && await (0, import_promises14.realpath)(root2) === root2,
      409,
      "COMMAND_DIRECTORY",
      "La directory di lavoro non \xE8 valida."
    );
    const file2 = await resolveExecutable(op.executable, cwd2, shell);
    const identity = sha256(JSON.stringify([
      directoryIdentity(await (0, import_promises14.lstat)(root2)),
      directoryIdentity(folder),
      await binaryIdentity(shell),
      await binaryIdentity(file2),
      searchPath()
    ]));
    return { root: root2, cwd: cwd2, file: file2, identity };
  };
  const plan = await inspect2();
  const { root, cwd, file } = plan;
  const scriptFlag = args.findIndex((arg) => /^-(?:Command|c)$/iu.test(arg));
  const script = scriptFlag >= 0 && scriptFlag === args.length - 2 ? args[scriptFlag + 1] : void 0;
  if (windows && script && /^(?:pwsh|powershell)\.exe$/iu.test(import_node_path14.default.basename(file)) && !/^\s*(?:using\s|param\s*\(|#requires|\[CmdletBinding)/iu.test(script)) {
    args[scriptFlag + 1] = "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); " + script;
  }
  const argv = [file, ...args];
  assert(!windows || JSON.stringify(argv).length < 32e3, 400, "COMMAND_ARGUMENTS", "La riga di comando supera il limite di Windows.");
  const readable = script && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|\r(?!\n)/u.test(script);
  const flags = readable ? args.slice(0, -1) : args;
  const platform = windows ? "Windows" : process.platform === "darwin" ? "macOS" : "Linux";
  const detail = [
    "Cartella di avvio    " + cwd,
    ...cwd === root ? [] : ["Cartella della chat    " + root],
    "Programma    " + file,
    (0, import_node_os9.hostname)() + " \xB7 " + platform + " " + process.arch + " \xB7 Tempo massimo " + timeoutMs / 1e3 + " s",
    "",
    "Il comando parte nella cartella indicata, senza isolamento. Pu\xF2 usare la rete e accedere anche ai file esterni consentiti al tuo utente.",
    ...flags.length ? ["", "Argomenti", ...flags.map((arg, i) => i + 1 + ")  " + (!arg || /[\x00-\x1f\x7f]|^\s|\s$/u.test(arg) ? JSON.stringify(arg) : arg))] : [],
    ...readable ? ["", "Script", args[args.length - 1]] : []
  ].join("\n");
  const approved = await request.approve({
    kind: "command",
    requiresExplicitApproval: true,
    title: "Esegui sul PC \xB7 " + import_node_path14.default.basename(file),
    detail,
    targetId: target.id,
    workspace: relative,
    digest: sha256(JSON.stringify([target.id, operationId, relative, plan.identity, argv, detail]))
  });
  if (!approved) return { ok: false, denied: true, output: "Comando rifiutato. Comando proposto non eseguito. Non riproporre l\u2019effetto con altri strumenti.", evidence: [] };
  const previous = previousTextSnapshot();
  const snapshot = async (before2 = false) => {
    if (!op.observeChanges) return;
    const files = /* @__PURE__ */ new Map();
    try {
      if (root === await (0, import_promises14.realpath)((0, import_node_os9.homedir)())) return;
      await workspaceDigest(
        new Workspace(root, AbortSignal.any([signal, AbortSignal.timeout(1500)])),
        files,
        { ...before2 ? previous : {}, exclude: workbenchProtectedPath }
      );
      return files;
    } catch {
      signal.throwIfAborted();
      return;
    }
  };
  const recheck = async () => {
    const current = await inspect2();
    assert(
      current.identity === plan.identity && current.root === root && current.cwd === cwd && current.file === file,
      409,
      "WORKSPACE_CHANGED",
      "La destinazione o l\u2019eseguibile \xE8 cambiato dopo l\u2019approvazione."
    );
    signal.throwIfAborted();
  };
  await recheck();
  const before = await snapshot(true);
  if (op.observeChanges) await recheck();
  const observed = await runNativeProcess(argv, cwd, timeoutMs, signal);
  const { output: raw, ...receipt } = observed;
  const output2 = visibleToolText(raw).slice(-96e3);
  const terminal = terminalReceipt(argv, cwd, output2, observed.truncated, observed.exitCode);
  const evidence = { ...receipt, kind: "process", targetId: target.id, workspace: relative, terminal, operationId };
  const result2 = {
    ok: observed.ok,
    output: output2,
    exitCode: observed.exitCode,
    evidence: [evidence],
    data: { native: true, fileChangesUnavailable: true }
  };
  if (!before || observed.cancelled || observed.nativeStopConfirmed === false) return result2;
  await recheck();
  const after = await snapshot();
  if (after) {
    const all = compareFileSnapshots(before, after), fileChanges = all.slice(0, 256);
    result2.changedFiles = fileChanges.map((change) => change.path);
    result2.data = { native: true, fileChanges, ...all.length > 256 ? { fileChangesTruncated: true } : {} };
    result2.evidence.push(...await observedPatches(
      new Workspace(root, signal),
      previous.texts,
      fileChanges,
      { targetId: evidence.targetId, workspace: relative, startedAt: evidence.startedAt, finishedAt: evidence.finishedAt }
    ));
  }
  return result2;
}

// src/execution/editor-files.ts
function desktopWorkingRoot(platform = process.platform, home = (0, import_node_os10.homedir)()) {
  return platform === "win32" && import_node_path15.default.win32.dirname(import_node_path15.default.win32.normalize(home)).toLowerCase() === "c:\\users" ? "C:\\Users" : home;
}
async function selectedDirectory(directory, deviceRoot = false) {
  const canonical = await (0, import_promises16.realpath)(directory);
  const entry = await (0, import_promises16.lstat)(canonical);
  const home = await (0, import_promises16.realpath)((0, import_node_os10.homedir)());
  if (deviceRoot) {
    const expected = await (0, import_promises16.realpath)(desktopWorkingRoot(process.platform, home));
    if (entry.isDirectory() && canonical === expected && canonical !== import_node_path15.default.parse(canonical).root && !workbenchProtectedPath(canonical))
      return { path: canonical, directoryIdentity: directoryIdentity(entry) };
    throw new Error("La radice del computer locale \xE8 cambiata.");
  }
  const relative = import_node_path15.default.relative(canonical, home);
  const system = process.platform === "win32" && [process.env.SystemRoot, process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.ProgramData].some((directory2) => directory2 && (canonical.toLowerCase() === directory2.toLowerCase() || canonical.toLowerCase().startsWith(directory2.toLowerCase() + import_node_path15.default.sep)));
  if (!entry.isDirectory() || system || process.getuid && entry.uid !== process.getuid() || !relative || !import_node_path15.default.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + import_node_path15.default.sep) || workbenchProtectedPath(canonical) || process.platform === "win32" && !/^[a-z]:\\/i.test(canonical))
    throw new Error("Scegli una cartella di progetto sul computer, separata dalla home e dalle cartelle di sistema.");
  return { path: canonical, directoryIdentity: directoryIdentity(entry) };
}
function normalizedDrive(directory) {
  return process.platform === "win32" ? directory.replace(/^[a-z]:/u, (drive) => drive.toUpperCase()) : directory;
}
async function editorChatDirectory(mount, directory, options = {}) {
  const current = await selectedDirectory(mount.path, mount.deviceRoot);
  if (current.path !== mount.path || current.directoryIdentity !== mount.directoryIdentity)
    throw new Error("La radice del progetto \xE8 cambiata.");
  const resolved = normalizedDrive(import_node_path15.default.resolve(directory));
  const profile = mount.deviceRoot ? normalizedDrive(await (0, import_promises16.realpath)((0, import_node_os10.homedir)())) : normalizedDrive(current.path);
  const legacy = options.allowLegacyRoot && resolved === normalizedDrive(current.path);
  if (!import_node_path15.default.isAbsolute(directory) || directory.split(import_node_path15.default.sep).includes("..") || workbenchProtectedPath(directory) || !legacy && resolved !== profile && !resolved.startsWith(profile + import_node_path15.default.sep))
    throw new Error("Scegli una cartella interna alla radice del progetto.");
  const canonical = await (0, import_promises16.realpath)(resolved);
  const relative = import_node_path15.default.relative(current.path, canonical);
  if (resolved !== normalizedDrive(canonical) || import_node_path15.default.isAbsolute(relative) || relative === ".." || relative.startsWith(".." + import_node_path15.default.sep) || workbenchProtectedPath(canonical))
    throw new Error("Scegli una cartella interna alla radice del progetto.");
  const entry = await (0, import_promises16.lstat)(canonical);
  if (!entry.isDirectory()) throw new Error("Seleziona una cartella.");
  return { path: canonical, workspace: relative.split(import_node_path15.default.sep).join("/") || ".", directoryIdentity: directoryIdentity(entry), rootIdentity: current.directoryIdentity };
}
async function executeEditorJob(mount, projectId, job, signal, confirmWrite) {
  if (!job.operation || !editorOperation(job.operation)) return { error: "Strumento non autorizzato per questo progetto." };
  const op = job.operation;
  const nativeShell = op.kind === "process" && !mount.commandSandbox ? mount.nativeShell : void 0;
  if (op.kind === "process" && (mount.platform !== process.platform || !nativeShell && (process.platform !== "linux" || mount.commandSandbox !== COMMAND_SANDBOX) || nativeShell && mount.deviceRoot && !job.folder))
    return { error: "Il PC non offre una shell utilizzabile per questa cartella. Verifica la cartella e la sessione di VS Code." };
  if ("path" in op && op.path !== void 0 && (typeof op.path !== "string" || /[:\\\x00-\x1f\x7f]/u.test(op.path) || workbenchProtectedPath(op.path) || process.platform === "win32" && op.path.split("/").some((part) => part !== "." && (/[<>?"|*]|[. ]$/u.test(part) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part)))))
    return { error: "Il percorso richiesto non \xE8 consentito." };
  const check = async () => {
    signal.throwIfAborted();
    if (!Number.isSafeInteger(job.expiresAt) || Date.now() >= job.expiresAt) throw new Error("L\u2019operazione \xE8 scaduta.");
    const current = await selectedDirectory(mount.path, mount.deviceRoot);
    if (current.path !== mount.path || current.directoryIdentity !== mount.directoryIdentity)
      throw new Error("La cartella del progetto \xE8 stata sostituita. Ricollegala da VS Code.");
    if (job.folder) {
      const observed = await editorChatDirectory(mount, job.folder.path);
      if (observed.workspace !== job.folder.workspace || observed.directoryIdentity !== job.folder.directoryIdentity || observed.rootIdentity !== job.folder.rootIdentity)
        throw new Error("La cartella della chat \xE8 cambiata. Selezionala di nuovo.");
    }
  };
  try {
    await check();
    let approval2;
    const request = {
      target: {
        id: "editor:" + projectId,
        nodeId: "editor",
        kind: "local",
        workspaceRoot: mount.path,
        commands: [],
        ...mount.deviceRoot && op.kind === "process" ? { workspaceSubdirectoriesOnly: true } : {}
      },
      workspace: job.folder?.workspace ?? ".",
      operation: op,
      operationId: job.operationId,
      signal,
      assertWritable: check,
      approve: async (proposed) => {
        if (!job.approvalDigest) {
          approval2 = proposed;
          return false;
        }
        if (proposed.digest !== job.approvalDigest) return false;
        return await confirmWrite(proposed) !== false;
      }
    };
    const result2 = nativeShell ? await executeEditorNativeCommand(request, nativeShell) : await executeLocal(request);
    await check();
    if (JSON.stringify(result2).length > 2e6) return { error: "Il risultato supera il limite della sessione di VS Code." };
    return { result: result2, ...approval2 ? { approval: approval2 } : {} };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Operazione sulla cartella non riuscita." };
  }
}

// vscode/src/editor-session.ts
async function nativeConsent(detail, signal, waitMs) {
  signal.throwIfAborted();
  const once = "Solo questo comando", folder = "Consenti per questa cartella";
  const prompt = vscode4.window.showWarningMessage("Eseguire il comando su questo PC?", {
    modal: true,
    detail: "Con \xABConsenti per questa cartella\xBB approverai i prossimi comandi solo in chat fino alla disconnessione.\n\n" + detail
  }, once, folder);
  const done = new AbortController();
  try {
    const timeout = (0, import_promises18.setTimeout)(waitMs, void 0, { signal: AbortSignal.any([signal, done.signal]) }).then(() => {
      throw new Error("La conferma in VS Code \xE8 scaduta. Il comando non \xE8 stato eseguito.");
    });
    const choice = await Promise.race([prompt, timeout]);
    return choice === once ? "once" : choice === folder ? "folder" : void 0;
  } catch (error) {
    signal.throwIfAborted();
    throw error;
  } finally {
    done.abort();
  }
}
async function observeRegisteredDirectory(selectedPath) {
  const path18 = await (0, import_promises17.realpath)(selectedPath);
  const entry = await (0, import_promises17.lstat)(path18);
  if (!entry.isDirectory()) throw new Error("La cartella del server non \xE8 disponibile.");
  return { path: path18, directoryIdentity: directoryIdentity(entry) };
}
var EditorSessions = class {
  selection;
  desktopAccount;
  desktopChoice;
  generation = 0;
  lifetime = new AbortController();
  connections = /* @__PURE__ */ new Map();
  context;
  constructor(context) {
    this.context = context;
  }
  async desktop() {
    if (!vscode4.workspace.isTrusted || !supportsLocalProjectFolders()) return;
    const { mount, device, home } = await this.desktopScope();
    return { localServerRoot: mount.path, localDevice: device, localUserHome: home };
  }
  assertDesktop(generation) {
    if (generation !== this.generation || !vscode4.workspace.isTrusted || !supportsLocalProjectFolders() || !["linux", "darwin", "win32"].includes(process.platform))
      throw new Error("Apri una finestra desktop locale e attendibile di VS Code.");
  }
  async desktopScope() {
    const generation = this.generation;
    this.assertDesktop(generation);
    const home = await (0, import_promises17.realpath)((0, import_node_os11.homedir)());
    const root = await selectedDirectory(desktopWorkingRoot(process.platform, home), true);
    const device = await this.device();
    this.assertDesktop(generation);
    return { mount: { ...root, deviceRoot: true }, home, generation, device };
  }
  async desktopPath(path18) {
    if (typeof path18 !== "string" || !path18 || path18.length > 4096 || path18.includes("\0"))
      throw new Error("Percorso del computer non valido.");
    const { mount, generation } = await this.desktopScope();
    const folder = await editorChatDirectory(mount, path18, { allowLegacyRoot: true });
    this.assertDesktop(generation);
    return folder.path;
  }
  async pickDesktopFolder(scope, action) {
    const picked = action === "home" ? scope.home : await chooseLocalProjectFolder(action === "create", {
      root: scope.home,
      validate: async (directory, name) => {
        this.assertDesktop(scope.generation);
        if (name && workbenchProtectedPath(name)) throw new Error("Nome cartella riservato.");
        await editorChatDirectory(scope.mount, directory);
        this.assertDesktop(scope.generation);
      }
    });
    if (!picked) return;
    const folder = await editorChatDirectory(scope.mount, picked);
    this.assertDesktop(scope.generation);
    return folder;
  }
  async chooseDesktopWorkspace(client, action) {
    secureEditorEndpoint(client.endpoint);
    if (action !== "home" && action !== "choose" && action !== "restore") throw new Error("Scelta cartella non valida.");
    const account = this.desktopAccount;
    if (!account?.userId || account.endpoint !== client.endpoint) throw new Error("Ricollega il gateway prima di scegliere la cartella.");
    const previous = this.desktopChoice;
    const scope = await this.desktopScope();
    const key = "yed1z.desktop-folder." + sha256(JSON.stringify([client.endpoint, account.userId, scope.device, scope.home]));
    let folder;
    if (action === "restore") {
      const saved = this.context.globalState.get(key);
      if (!saved || saved.rootIdentity !== scope.mount.directoryIdentity || typeof saved.path !== "string") return;
      folder = await editorChatDirectory(scope.mount, saved.path).catch(() => void 0);
      if (previous !== this.desktopChoice || !folder || folder.path !== saved.path || folder.directoryIdentity !== saved.directoryIdentity || folder.workspace !== saved.workspace) return;
    } else {
      folder = await this.pickDesktopFolder(scope, action);
      if (!folder) return;
      await this.context.globalState.update(key, folder);
    }
    this.assertDesktop(scope.generation);
    const id = (0, import_node_crypto10.randomBytes)(16).toString("hex");
    this.desktopChoice = { id, endpoint: client.endpoint, scope, folder };
    return { id, path: folder.path };
  }
  async desktopProof(client, projectId, scope) {
    const saved = this.context.globalState.get(this.preference(client, projectId));
    if (!saved?.deviceRoot || saved.device !== scope.device || saved.platform !== process.platform || saved.path !== scope.mount.path || saved.directoryIdentity !== scope.mount.directoryIdentity)
      throw new Error("La cartella non appartiene a questo computer.");
    const proof = await this.connect(client, projectId);
    this.assertDesktop(scope.generation);
    return proof;
  }
  async currentDesktopChoice(client, id) {
    const choice = this.desktopChoice;
    if (!choice || choice.id !== id || choice.endpoint !== client.endpoint || choice.scope.generation !== this.generation)
      throw new Error("La scelta della cartella \xE8 scaduta. Sceglila di nuovo.");
    const scope = await this.desktopScope();
    if (scope.device !== choice.scope.device || scope.home !== choice.scope.home || scope.mount.path !== choice.scope.mount.path || scope.mount.directoryIdentity !== choice.scope.mount.directoryIdentity)
      throw new Error("Il computer o la cartella utente sono cambiati. Scegli di nuovo la cartella.");
    return { choice, scope };
  }
  async checkedDesktopFolder(scope, choice) {
    const folder = await editorChatDirectory(scope.mount, choice.folder.path);
    this.assertDesktop(scope.generation);
    if (this.desktopChoice !== choice || folder.path !== choice.folder.path || folder.directoryIdentity !== choice.folder.directoryIdentity)
      throw new Error("La cartella \xE8 cambiata. Sceglila di nuovo.");
    return folder;
  }
  async prepareDesktopConversation(client, projectId, id) {
    const { choice, scope } = await this.currentDesktopChoice(client, id);
    const proof = await this.desktopProof(client, projectId, scope);
    const folder = await this.checkedDesktopFolder(scope, choice);
    return { proof, folder: folder.workspace === "." ? null : folder };
  }
  // Both the embedded PTY and the native Explorer use the same validated target.
  async authorizeDesktopTarget(client, value2) {
    const generation = this.generation;
    this.assertDesktop(generation);
    secureEditorEndpoint(client.endpoint);
    const { userId, path: path18, choiceId, conversationId } = value2 ?? {};
    const validId = (id) => typeof id === "string" && /^[a-zA-Z0-9_-]{1,200}$/u.test(id);
    if (!userId || !path18 || (conversationId === void 0 ? !validId(choiceId) : !validId(conversationId) || choiceId !== void 0))
      throw new Error("Scegli una cartella su Questo PC.");
    const url = "/api/bootstrap?threads=index&limit=1" + (conversationId ? "&selected=" + conversationId : "");
    const response = await client.request("GET", url, void 0, AbortSignal.timeout(15e3));
    const data = await boundedJson(response);
    if (!response.ok || data?.user?.id !== userId || !["admin", "operator"].includes(data.user.role))
      throw new Error("Gli strumenti locali richiedono un operatore. Verifica l\u2019accesso a YED1Z.");
    this.assertDesktop(generation);
    let folder;
    if (conversationId) {
      const chat = data.conversations.find((item) => item.id === conversationId);
      const project = data.projects.find((item) => item.id === chat?.projectId);
      const scope = await this.desktopScope();
      if (!chat || chat.ownerId !== userId || chat.serverId || chat.serverScope || !project || project.ownerId !== userId || project.serverId || project.targetId || !project.editorFolder?.deviceRoot || project.editorFolder.device !== scope.device || project.editorFolder.path !== scope.mount.path)
        throw new Error("Questa conversazione non appartiene a questo computer.");
      const saved = chat.editorChatFolder;
      const directory = saved?.path ?? project.editorFolder.path;
      if (directory !== path18) throw new Error("La cartella della conversazione \xE8 cambiata.");
      await this.desktopProof(client, project.id, scope);
      folder = await editorChatDirectory(scope.mount, directory);
      if (saved && (folder.directoryIdentity !== saved.directoryIdentity || folder.rootIdentity !== saved.rootIdentity))
        throw new Error("La cartella \xE8 cambiata. Sceglila di nuovo.");
    } else {
      const { choice, scope } = await this.currentDesktopChoice(client, choiceId);
      folder = await this.checkedDesktopFolder(scope, choice);
    }
    this.assertDesktop(generation);
    if (folder.path !== path18) throw new Error("La cartella \xE8 cambiata. Sceglila di nuovo.");
    return folder.path;
  }
  desktopTargetCurrent(endpoint2, userId, choiceId) {
    return vscode4.workspace.isTrusted && supportsLocalProjectFolders() && this.desktopAccount?.endpoint === endpoint2 && this.desktopAccount.userId === userId && (!choiceId || this.desktopChoice?.id === choiceId);
  }
  // Native editor fallback for older panels. Only the user controls the terminal.
  async openDesktopTerminal(client, value2) {
    const path18 = await this.authorizeDesktopTarget(client, value2);
    vscode4.window.createTerminal({ name: "YED1Z \xB7 " + (0, import_node_path16.basename)(path18), cwd: vscode4.Uri.file(path18) }).show();
  }
  async device() {
    const machineId = process.platform === "linux" ? await (0, import_promises17.readFile)("/etc/machine-id", "utf8").then((value2) => value2.trim()).catch(() => void 0) : void 0;
    return sha256("yed1z-editor\0" + (machineId || vscode4.env.machineId) + "\0" + process.platform);
  }
  async choose(client, expectedCurrent) {
    const endpoint2 = client.endpoint;
    secureEditorEndpoint(endpoint2);
    const generation = this.generation;
    if (!vscode4.workspace.isTrusted) throw new Error("Rendi attendibile la finestra di VS Code per collegare una cartella.");
    if (process.platform !== "win32" && process.platform !== "darwin" && process.platform !== "linux")
      throw new Error("Questo host di VS Code non pu\xF2 eseguire gli strumenti sui file.");
    const picked = await pickEditorWorkspaceFolder(expectedCurrent);
    if (!picked) return;
    const id = (0, import_node_crypto10.randomBytes)(16).toString("hex");
    let selection;
    if (vscode4.env.remoteName === "ssh-remote") {
      const folder = await observeRegisteredDirectory(picked.fsPath);
      const editor = { path: folder.path, machineIdentity: await editorMachineIdentity() };
      const response = await client.request("POST", "/api/workbench/editor", { editor, discover: true }, AbortSignal.timeout(16e3));
      const context = await boundedJson(response);
      if (!response.ok || context?.binding?.path !== folder.path)
        throw new Error(context?.error ?? "Questa cartella non \xE8 raggiungibile da un runner autorizzato sul server di VS Code. Scegli una cartella sotto una radice registrata.");
      selection = { id, endpoint: endpoint2, generation, directoryIdentity: folder.directoryIdentity, recommendation: { id, path: folder.path, editor, binding: context.binding } };
    } else {
      const folder = await selectedDirectory(picked.fsPath);
      const key = (0, import_node_crypto10.randomBytes)(32).toString("hex");
      selection = { id, endpoint: endpoint2, generation, key, mount: {
        ...folder,
        host: (0, import_node_os11.hostname)(),
        device: await this.device(),
        platform: process.platform,
        keyDigest: sha256(key)
      } };
    }
    if (generation !== this.generation) throw new Error("L\u2019accesso a YED1Z \xE8 cambiato. Scegli di nuovo la cartella.");
    this.selection = selection;
    return selection.recommendation ?? { id, path: selection.mount.path };
  }
  async prepareDesktop(client) {
    secureEditorEndpoint(client.endpoint);
    const { generation, mount: folder, device } = await this.desktopScope();
    const key = (0, import_node_crypto10.randomBytes)(32).toString("hex"), keyDigest = sha256(key);
    const mount = {
      ...folder,
      host: (0, import_node_os11.hostname)(),
      device,
      platform: process.platform,
      keyDigest
    };
    const pending = this.preference(client, "pending-" + keyDigest);
    await this.context.secrets.store(pending, key);
    if (generation !== this.generation) {
      await this.context.secrets.delete(pending);
      throw new Error("L\u2019accesso a YED1Z \xE8 cambiato. Apri di nuovo la conversazione.");
    }
    return { id: (0, import_node_crypto10.randomBytes)(16).toString("hex"), generation, endpoint: client.endpoint, mount, key };
  }
  async prepare(client, selectionId) {
    const selected = this.selection;
    if (!selected || selected.id !== selectionId || selected.endpoint !== client.endpoint || !vscode4.workspace.isTrusted)
      throw new Error("La scelta della cartella \xE8 scaduta. Sceglila di nuovo.");
    const pinned = selected.recommendation ? { path: selected.recommendation.path, directoryIdentity: selected.directoryIdentity } : selected.mount;
    const current = selected.recommendation ? await observeRegisteredDirectory(pinned.path) : await selectedDirectory(pinned.path, selected.mount.deviceRoot);
    if (current.path !== pinned.path || current.directoryIdentity !== pinned.directoryIdentity)
      throw new Error("La cartella \xE8 cambiata. Sceglila di nuovo.");
    return selected;
  }
  preference(client, projectId) {
    return "yed1z.editor-workspace." + sha256(client.endpoint) + "/" + projectId;
  }
  async folder(client, projectId) {
    const mount = this.context.globalState.get(this.preference(client, projectId));
    if (!mount) return;
    await this.connect(client, projectId);
    return mount.path;
  }
  reconnectDesktop(client, projects, userId) {
    if (this.desktopAccount && (this.desktopAccount.endpoint !== client.endpoint || this.desktopAccount.userId !== userId))
      this.dispose();
    this.desktopAccount = { endpoint: client.endpoint, userId };
    if (!vscode4.workspace.isTrusted || !supportsLocalProjectFolders()) return;
    for (const project of projects) {
      if (project.ownerId === userId && project.editorFolder?.deviceRoot && !this.connections.has(project.id) && this.context.globalState.get(this.preference(client, project.id))?.deviceRoot)
        void this.connect(client, project.id).catch(() => {
        });
    }
  }
  async selectChatFolder(client, projectId, action) {
    const scope = await this.desktopScope();
    const proof = await this.desktopProof(client, projectId, scope);
    const folder = await this.pickDesktopFolder(scope, action === "reset" ? "home" : action === "create" ? "create" : "choose");
    if (!folder) return;
    return { proof, folder: folder.workspace === "." ? null : folder };
  }
  async discardDesktop(client, mount) {
    if (mount.deviceRoot) await this.context.secrets.delete(this.preference(client, "pending-" + mount.keyDigest));
  }
  async remember(client, project, selected, created, registeredDigest) {
    if (!project.editorFolder || project.editorFolder.path !== selected.mount.path) throw new Error("Il gateway non ha confermato la cartella di VS Code.");
    const preference = this.preference(client, project.id);
    const digest2 = created ? selected.mount.keyDigest : registeredDigest ?? this.context.globalState.get(preference)?.keyDigest;
    let paired = false;
    if (digest2 && /^[a-f0-9]{64}$/u.test(digest2)) {
      let key = await this.context.secrets.get(preference);
      if (!key || sha256(key) !== digest2) {
        key = digest2 === selected.mount.keyDigest ? selected.key : await this.context.secrets.get(this.preference(client, "pending-" + digest2));
        if (!key) key = await this.context.secrets.get(preference);
      }
      if (key && sha256(key) === digest2) {
        await this.context.secrets.store(preference, key);
        await this.context.globalState.update(preference, { ...selected.mount, keyDigest: digest2 });
        paired = true;
        if (this.generation === selected.generation && (selected.mount.deviceRoot || this.selection === selected))
          void this.connect(client, project.id).catch(() => {
          });
      }
    }
    await this.discardDesktop(client, selected.mount);
    if (this.selection === selected) this.selection = void 0;
    if (!paired) throw new Error("Questa radice \xE8 gi\xE0 collegata. Riapri la conversazione nel profilo VS Code che conserva la chiave del dispositivo.");
  }
  async connect(client, projectId) {
    if (!vscode4.workspace.isTrusted) throw new Error("Rendi attendibile la finestra di VS Code per lavorare sui file.");
    const generation = this.generation, lifetime = this.lifetime.signal;
    const assertCurrent = () => {
      if (generation !== this.generation || lifetime.aborted || !vscode4.workspace.isTrusted)
        throw new Error("L\u2019accesso a YED1Z \xE8 cambiato durante il collegamento. Riapri la conversazione.");
    };
    const preference = this.preference(client, projectId);
    const savedMount = this.context.globalState.get(preference), key = await this.context.secrets.get(preference);
    assertCurrent();
    if (!savedMount || !key) throw new Error("Apri il progetto in VS Code sul computer che ha collegato la cartella, con la chiave del titolare.");
    const mount = { ...savedMount };
    if (mount.deviceRoot && !supportsLocalProjectFolders()) throw new Error("Apri il progetto in una finestra desktop locale.");
    const current = await selectedDirectory(mount.path, mount.deviceRoot);
    assertCurrent();
    if (current.path !== mount.path || current.directoryIdentity !== mount.directoryIdentity) throw new Error("La cartella del progetto \xE8 cambiata.");
    const proof = { path: mount.path, directoryIdentity: mount.directoryIdentity };
    const started = this.connections.get(projectId);
    if (started) {
      await started.ready;
      assertCurrent();
      return { sessionId: started.id, key: started.key, ...proof };
    }
    if (mount.platform !== process.platform) throw new Error("Il sistema operativo \xE8 cambiato. Collega di nuovo la cartella da Questo PC.");
    mount.commandSandbox = await commandSandboxAvailable(AbortSignal.any([lifetime, AbortSignal.timeout(6e3)])).catch(() => false) ? COMMAND_SANDBOX : void 0;
    mount.nativeShell = !mount.commandSandbox && mount.device === await this.device() ? await editorNativeShell() : void 0;
    assertCurrent();
    if (mount.deviceRoot && !supportsLocalProjectFolders()) throw new Error("Apri il progetto in una finestra desktop locale.");
    const concurrent = this.connections.get(projectId);
    if (concurrent) {
      await concurrent.ready;
      assertCurrent();
      return { sessionId: concurrent.id, key: concurrent.key, ...proof };
    }
    const id = (0, import_node_crypto10.randomBytes)(16).toString("hex"), stop = new AbortController();
    const auth = { key, session: id, commandSandbox: mount.commandSandbox ?? null, nativeShell: mount.nativeShell ?? null, filenameSearch: true };
    const permittedFolders = /* @__PURE__ */ new Set();
    const ready = client.editorRequest(projectId, "poll", { ...auth, wait: false }, stop.signal).then(() => {
    });
    const connection = { id, key, stop, ready };
    this.connections.set(projectId, connection);
    void ready.then(async () => {
      while (!stop.signal.aborted && vscode4.workspace.isTrusted) {
        try {
          const { job } = await client.editorRequest(projectId, "poll", auth, stop.signal);
          if (!job) continue;
          const processJob = job.operation.kind === "process", jobStop = new AbortController();
          const consentMs = processJob && job.approvalDigest && mount.nativeShell && job.consentMs && Number.isSafeInteger(job.consentMs) && job.consentMs > 0 ? Math.min(job.consentMs, EDITOR_NATIVE_CONSENT_MS) : 0;
          const lifetime2 = job.operation.kind === "process" ? Math.min(3e5, Math.max(50, job.operation.timeoutMs ?? 9e4)) + 15e3 + consentMs : 2e4;
          const remaining = Number.isSafeInteger(job.expiresAt) ? Math.max(0, job.expiresAt - Date.now()) : 0;
          const signal = AbortSignal.any([stop.signal, jobStop.signal, AbortSignal.timeout(Math.min(lifetime2, remaining))]);
          let confirmed = false, checking = false, awaitingConsent = false;
          const pulse = processJob ? setInterval(() => {
            if (checking || !confirmed && !awaitingConsent || signal.aborted) return;
            const duringPrompt = awaitingConsent;
            checking = true;
            void (async () => {
              if (!vscode4.workspace.isTrusted) throw new Error("La finestra di VS Code non \xE8 pi\xF9 attendibile.");
              await client.editorRequest(projectId, "confirm", {
                ...auth,
                jobId: job.id,
                heartbeat: true,
                ...duringPrompt ? { awaitingConsent: true } : {}
              }, AbortSignal.any([signal, AbortSignal.timeout(4e3)]));
            })().catch((error) => {
              if (!duringPrompt || awaitingConsent) jobStop.abort(error);
            }).finally(() => {
              checking = false;
            });
          }, 4e3) : void 0;
          let value2;
          try {
            value2 = await executeEditorJob(mount, projectId, job, signal, async (proposal) => {
              assertCurrent();
              const folder = job.folder ?? mount;
              const identity = JSON.stringify([folder.path, folder.directoryIdentity]);
              let remember = false;
              if (processJob && mount.nativeShell && !permittedFolders.has(identity)) {
                awaitingConsent = consentMs > 0;
                try {
                  const choice = await nativeConsent(proposal.detail, signal, consentMs || lifetime2);
                  if (!choice) return false;
                  remember = choice === "folder";
                } finally {
                  awaitingConsent = false;
                }
              }
              signal.throwIfAborted();
              assertCurrent();
              await client.editorRequest(projectId, "confirm", { ...auth, jobId: job.id }, signal);
              signal.throwIfAborted();
              assertCurrent();
              if (remember) permittedFolders.add(identity);
              confirmed = true;
            });
          } finally {
            if (pulse) clearInterval(pulse);
          }
          await client.editorRequest(projectId, "complete", { ...auth, jobId: job.id, value: value2 }, stop.signal);
        } catch (error) {
          if (stop.signal.aborted || error instanceof EditorConnectionDenied) break;
          await (0, import_promises18.setTimeout)(1e3, void 0, { signal: stop.signal }).catch(() => {
          });
        }
      }
    }).catch(() => {
    }).finally(() => {
      if (this.connections.get(projectId) === connection) this.connections.delete(projectId);
      void client.editorRequest(projectId, "disconnect", auth, AbortSignal.timeout(4e3)).catch(() => {
      });
    });
    await ready;
    assertCurrent();
    return { sessionId: id, key, ...proof };
  }
  dispose() {
    this.generation++;
    this.lifetime.abort(new Error("La sessione di YED1Z \xE8 stata chiusa."));
    this.lifetime = new AbortController();
    this.selection = void 0;
    this.desktopAccount = void 0;
    this.desktopChoice = void 0;
    for (const connection of this.connections.values()) connection.stop.abort();
    this.connections.clear();
  }
};

// vscode/src/desktop-terminal.ts
var import_node_crypto11 = require("node:crypto");
var import_promises19 = require("node:fs/promises");
var import_node_module = require("node:module");
var import_node_os12 = require("node:os");
var import_node_path17 = __toESM(require("node:path"), 1);
var vscode5 = __toESM(require("vscode"), 1);
var MAX_RUNNING = 4;
var MAX_BUFFER = 256 * 1024;
var IDLE_TIMEOUT = 30 * 60 * 1e3;
var CLOSED_RETENTION = 5 * 60 * 1e3;
function terminalModule() {
  const root = vscode5.env.appRoot;
  if (root && import_node_path17.default.isAbsolute(root)) {
    const load = (0, import_node_module.createRequire)(import_node_path17.default.join(root, "package.json"));
    for (const dir of ["node_modules", "node_modules.asar", "node_modules.asar.unpacked"]) {
      try {
        const addon = load(import_node_path17.default.join(root, dir, "node-pty"));
        if (typeof addon.spawn === "function") return addon;
      } catch {
      }
    }
  }
  throw new Error("Il terminale integrato non \xE8 disponibile in questa installazione di VS Code. Apri il terminale nativo.");
}
function desktopShell(platform, detected, source) {
  const windows2 = platform === "win32";
  const keys = new Map(Object.keys(source).map((key) => [windows2 ? key.toUpperCase() : key, key]));
  const env6 = { TERM: "xterm-256color", COLORTERM: "truecolor" };
  for (const key of [
    "PATH",
    "HOME",
    "USER",
    "LOGNAME",
    "SHELL",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "TMPDIR",
    "SystemRoot",
    "windir",
    "ComSpec",
    "PATHEXT",
    "TEMP",
    "TMP",
    "APPDATA",
    "LOCALAPPDATA",
    "ProgramData",
    "ALLUSERSPROFILE",
    "ProgramFiles",
    "ProgramFiles(x86)",
    "ProgramW6432",
    "USERPROFILE",
    "USERNAME",
    "HOMEDRIVE",
    "HOMEPATH",
    "PSModulePath"
  ]) {
    const actual = keys.get(windows2 ? key.toUpperCase() : key);
    if (actual && source[actual] !== void 0) env6[key] = source[actual];
  }
  const host2 = windows2 ? import_node_path17.default.win32 : import_node_path17.default.posix;
  const fallback = windows2 ? env6.ComSpec : env6.SHELL || "/bin/sh";
  const shell = host2.isAbsolute(detected || "") ? detected : fallback;
  if (!shell || !host2.isAbsolute(shell)) throw new Error("Configura una shell predefinita in VS Code.");
  return { shell, env: env6 };
}
function launch(cwd, cols, rows) {
  const { shell, env: env6 } = desktopShell(process.platform, vscode5.env.shell, process.env);
  return terminalModule().spawn(shell, [], { name: "xterm-256color", cwd, cols, rows, env: env6 });
}
async function childDirectory(root, relative) {
  if (relative === void 0 || relative === ".") return root;
  if (typeof relative !== "string" || relative.length > 4096 || !relative.split("/").every(validFolderName) || workbenchProtectedPath(relative)) throw new Error("Scegli una sottocartella del percorso attivo.");
  const cwd = import_node_path17.default.join(root, relative);
  if (await (0, import_promises19.realpath)(cwd) !== cwd || !(await (0, import_promises19.lstat)(cwd)).isDirectory()) throw new Error("La sottocartella \xE8 cambiata.");
  return cwd;
}
function readTarget(value2) {
  const { userId, path: path18, choiceId, conversationId } = value2 ?? {};
  const id = (v) => typeof v === "string" && /^[a-zA-Z0-9_-]{1,200}$/u.test(v);
  if (typeof userId === "string" && userId && typeof path18 === "string" && path18 && path18.length <= 4096) {
    if (id(choiceId) && conversationId === void 0) return { userId, path: path18, choiceId };
    if (id(conversationId) && choiceId === void 0) return { userId, path: path18, conversationId };
  }
  throw new Error("Scegli una cartella su Questo PC.");
}
function size(value2, min, max, fallback) {
  if (value2 === void 0) return fallback;
  if (typeof value2 !== "number" || !Number.isSafeInteger(value2)) throw new Error("Dimensione terminale non valida.");
  return Math.max(min, Math.min(max, value2));
}
var DesktopTerminals = class {
  sessions = /* @__PURE__ */ new Map();
  generation = 0;
  editor;
  emit;
  constructor(editor, emit) {
    this.editor = editor;
    this.emit = emit;
  }
  reconcile(endpoint2, user, bootstrap) {
    if (!user || !["admin", "operator"].includes(user.role ?? "") || [...this.sessions.values()].some((item) => item.endpoint !== endpoint2 || item.target.userId !== user.id)) {
      this.dispose();
      return;
    }
    for (const item of this.sessions.values()) {
      if (!this.current(item)) {
        this.drop(item);
        continue;
      }
      const id = item.target.conversationId;
      if (!id || !bootstrap) continue;
      const chat = bootstrap.conversations?.find((entry) => entry.id === id);
      if (!chat) {
        if (bootstrap.chatArchive?.ids && !bootstrap.chatArchive.ids.includes(id)) this.drop(item);
        continue;
      }
      const project = bootstrap.projects?.find((entry) => entry.id === chat.projectId);
      if (chat.ownerId !== user.id || chat.serverId || chat.serverScope || project?.ownerId !== user.id || project.serverId || project.targetId || !project.editorFolder?.deviceRoot || (chat.editorChatFolder?.path ?? project.editorFolder.path) !== item.target.path) this.drop(item);
    }
  }
  current(item) {
    return this.sessions.get(item.session.id) === item && this.editor.desktopTargetCurrent(item.endpoint, item.target.userId, item.target.choiceId);
  }
  drop(item) {
    this.sessions.delete(item.session.id);
    clearTimeout(item.timer);
    clearTimeout(item.flush);
    for (const listener of item.listeners) listener.dispose();
    if (item.session.status === "running") {
      try {
        item.process.kill();
      } catch {
      }
    }
  }
  flush(item) {
    clearTimeout(item.flush);
    item.flush = void 0;
    if (!item.pending) return;
    const chunk = item.pending;
    item.pending = "";
    item.buffer = (item.buffer + chunk).slice(-MAX_BUFFER);
    item.session.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    this.emit({
      id: 0,
      ownerId: item.target.userId,
      type: "terminal.output",
      createdAt: item.session.updatedAt,
      data: { sessionId: item.session.id, seq: ++item.seq, chunk }
    });
  }
  idle(item) {
    clearTimeout(item.timer);
    item.timer = setTimeout(() => {
      try {
        item.process.kill();
      } catch {
        this.drop(item);
      }
    }, IDLE_TIMEOUT).unref();
  }
  open(endpoint2, target, cwd, cols, rows) {
    const records = [...this.sessions.values()];
    if (records.filter((item2) => item2.session.status === "running").length >= MAX_RUNNING)
      throw new Error("Puoi aprire fino a quattro terminali su Questo PC. Chiudine uno per continuare.");
    const closed = records.filter((item2) => item2.session.status === "closed");
    if (closed.length >= MAX_RUNNING) this.drop(closed[0]);
    const pty = launch(cwd, cols, rows);
    const now2 = (/* @__PURE__ */ new Date()).toISOString();
    const session = {
      id: "desktop-" + (0, import_node_crypto11.randomUUID)(),
      serverId: "desktop",
      serverLabel: (0, import_node_os12.hostname)(),
      kind: "local",
      cwd,
      cols,
      rows,
      status: "running",
      createdAt: now2,
      updatedAt: now2
    };
    const item = { session, endpoint: endpoint2, target, process: pty, checkedAt: Date.now(), buffer: "", pending: "", seq: 0, listeners: [] };
    this.sessions.set(session.id, item);
    this.idle(item);
    item.listeners.push(pty.onData((data) => {
      if (!this.current(item)) {
        this.drop(item);
        return;
      }
      item.pending += data;
      if (item.pending.length >= 8192) this.flush(item);
      else item.flush ??= setTimeout(() => {
        if (this.current(item)) this.flush(item);
        else this.drop(item);
      }, 16);
    }), pty.onExit(({ exitCode, signal }) => {
      clearTimeout(item.timer);
      session.status = "closed";
      if (!this.current(item)) {
        this.drop(item);
        return;
      }
      this.flush(item);
      session.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      session.exitCode = exitCode;
      session.signal = signal ? String(signal) : null;
      this.emit({
        id: 0,
        ownerId: target.userId,
        type: "terminal.closed",
        createdAt: session.updatedAt,
        data: { sessionId: session.id, exitCode, signal: session.signal }
      });
      item.timer = setTimeout(() => this.drop(item), CLOSED_RETENTION).unref();
    }));
    return { ...session };
  }
  async request(client, value2, action, message) {
    const target = readTarget(value2);
    const { endpoint: endpoint2 } = client, generation = this.generation;
    const matches = (item2) => item2.endpoint === endpoint2 && item2.target.userId === target.userId && item2.target.choiceId === target.choiceId && item2.target.conversationId === target.conversationId && item2.target.path === target.path;
    const check = () => {
      if (this.generation !== generation || !this.editor.desktopTargetCurrent(endpoint2, target.userId, target.choiceId))
        throw new Error("La sessione o la cartella di Questo PC \xE8 cambiata.");
    };
    for (const item2 of this.sessions.values()) if (!this.current(item2)) this.drop(item2);
    check();
    const authorize = async () => {
      try {
        const directory = await this.editor.authorizeDesktopTarget(client, target);
        check();
        if (directory !== target.path) throw new Error("La cartella del terminale \xE8 cambiata.");
        return directory;
      } catch (error) {
        if (generation === this.generation) {
          for (const item2 of this.sessions.values()) if (matches(item2)) this.drop(item2);
        }
        throw error;
      }
    };
    if (action === "list") {
      await authorize();
      return { sessions: [...this.sessions.values()].filter(matches).map((item2) => ({ ...item2.session })) };
    }
    if (action === "open") {
      const cwd = await childDirectory(await authorize(), message.relativePath);
      check();
      return this.open(endpoint2, target, cwd, size(message.cols, 10, 400, 100), size(message.rows, 4, 200, 30));
    }
    const item = typeof message.sessionId === "string" && this.sessions.get(message.sessionId);
    if (!item || !matches(item)) throw new Error("Sessione terminale non disponibile per questa cartella.");
    if (action === "close") {
      this.drop(item);
      return;
    }
    if (action === "snapshot" || Date.now() - item.checkedAt > 5e3) {
      await authorize();
      if (!this.current(item)) throw new Error("La sessione terminale \xE8 chiusa.");
      item.checkedAt = Date.now();
    }
    if (action === "snapshot") {
      this.flush(item);
      return { ...item.session, buffer: item.buffer, seq: item.seq };
    }
    if (item.session.status !== "running") throw new Error("La sessione terminale \xE8 chiusa.");
    if (action === "input") {
      if (typeof message.data !== "string" || !message.data || Buffer.byteLength(message.data) > 16384)
        throw new Error("Input terminale non valido o troppo grande.");
      item.process.write(message.data);
      this.idle(item);
      return;
    }
    if (action === "resize") {
      const cols = size(message.cols, 10, 400, item.session.cols), rows = size(message.rows, 4, 200, item.session.rows);
      item.process.resize(cols, rows);
      Object.assign(item.session, { cols, rows, updatedAt: (/* @__PURE__ */ new Date()).toISOString() });
      this.idle(item);
      return { ...item.session };
    }
    throw new Error("Azione terminale non valida.");
  }
  dispose() {
    this.generation++;
    for (const session of this.sessions.values()) this.drop(session);
  }
};

// vscode/src/desktop-files.ts
var import_node_fs6 = require("node:fs");
var import_promises20 = require("node:fs/promises");
var import_node_os13 = require("node:os");
var import_node_path18 = __toESM(require("node:path"), 1);
function portablePath(value2) {
  return value2.length <= 4096 && !workbenchProtectedPath(value2) && value2.split("/").every((part) => part && part !== "." && part !== ".." && !/[:\\\p{Cc}]/u.test(part) && (process.platform !== "win32" || !/[<>?"|*]|[. ]$/u.test(part) && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part)));
}
async function desktopFiles(root, action, relativePath2, cursor) {
  if (typeof relativePath2 !== "string" || cursor !== void 0 && (action !== "list" || typeof cursor !== "string" || !/^[a-zA-Z0-9_-]{1,2048}$/u.test(cursor)))
    throw new Error("Richiesta Explorer non valida.");
  if (action !== "find" && !(action === "list" && (relativePath2 === "" || relativePath2 === ".")) && !portablePath(relativePath2))
    throw new Error("Percorso non consentito per questa cartella.");
  if (workbenchProtectedPath(root) || root !== await (0, import_promises20.realpath)(root) || root === import_node_path18.default.parse(root).root)
    throw new Error("Scegli una cartella di lavoro valida.");
  if (process.platform === "win32") {
    const fromProfile = import_node_path18.default.relative(await (0, import_promises20.realpath)((0, import_node_os13.homedir)()), root);
    if (fromProfile === ".." || fromProfile.startsWith("..\\") || import_node_path18.default.isAbsolute(fromProfile))
      throw new Error("Seleziona una cartella nel tuo profilo di Windows.");
  }
  const signal = AbortSignal.timeout(15e3);
  if (action === "list" || action === "find") {
    const result2 = await executeWorkbenchRead({
      target: { id: "desktop", nodeId: "editor", kind: "local", workspaceRoot: root, commands: [] },
      signal,
      approve: async () => false,
      operation: action === "list" ? { kind: "browse-directory", path: relativePath2 || ".", cursor, view: "explorer" } : { kind: "scan-workbench", query: relativePath2, view: "explorer" }
    });
    if (action === "list") return result2.data;
    const scan2 = result2.data;
    return { ...scan2, path: root, omitted: 0 };
  }
  const workspace5 = new Workspace(root, signal);
  if (action === "open") {
    await workspace5.read(relativePath2);
    const file = await workspace5.resolve(relativePath2);
    if (file !== await (0, import_promises20.realpath)(file)) throw new Error("Il file \xE8 cambiato. Aggiorna la cartella.");
    const vscode7 = require("vscode");
    const document = await vscode7.workspace.openTextDocument(vscode7.Uri.file(file));
    await vscode7.window.showTextDocument(document, { preview: true });
    return;
  }
  if (action !== "file" && action !== "directory") throw new Error("Azione Explorer non valida.");
  const name = import_node_path18.default.posix.basename(relativePath2);
  if (!validFolderName(name)) throw new Error("Inserisci un nome, senza percorso.");
  const directory = await workspace5.resolve(import_node_path18.default.posix.dirname(relativePath2));
  const parent = await (0, import_promises20.lstat)(directory);
  if (!parent.isDirectory() || parent.isSymbolicLink() || directory !== await (0, import_promises20.realpath)(directory))
    throw new Error("La cartella \xE8 cambiata. Aggiorna la vista.");
  const handle = process.platform === "linux" ? await (0, import_promises20.open)(directory, import_node_fs6.constants.O_RDONLY | import_node_fs6.constants.O_DIRECTORY | import_node_fs6.constants.O_NOFOLLOW) : void 0;
  try {
    if (handle) {
      const current = await handle.stat();
      if (current.dev !== parent.dev || current.ino !== parent.ino) throw new Error("La cartella \xE8 cambiata. Aggiorna la vista.");
    }
    const dest = import_node_path18.default.join(handle ? "/proc/self/fd/" + handle.fd : directory, name);
    if (action === "directory") await (0, import_promises20.mkdir)(dest, { mode: 448 });
    else await (await (0, import_promises20.open)(dest, "wx", 384)).close();
  } catch (reason) {
    if (reason.code === "EEXIST") throw new Error("Esiste gi\xE0 una voce con questo nome.");
    throw reason;
  } finally {
    await handle?.close();
  }
}

// src/shared/request-steps.ts
var nextInstruction = /(?:[.!?;,]\s+(?:(?:e|and)\s+)?(?:(?:poi|then|quindi)\s+)?|\s+(?:(?:e|and)(?:\s+(?:poi|then))?|poi|quindi|then)\s+)(?=(?:cerca|cercami|trova|consulta|vedi|guarda|migliora|implementa|correggi|sistema|dimmi|spiegami|riassumi|confronta|leggi|apri|ispeziona|elenca|scrivi|salva|crea|prepara|redigi|genera|aggiungi|aggiorna|modifica|esegui|lancia|avvia|testa|search|find|look up|check|fix|implement|tell me|explain|summarize|compare|read|open|inspect|list|write|save|create|prepare|draft|generate|add|update|edit|run|execute|test)\b)/iu;
function splitRequestSteps(text) {
  return text.split(nextInstruction);
}

// src/shared/web-source.ts
function publicWebUrl(link) {
  try {
    const url = new URL(link);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port || url.href.length > 2e3) return;
    if (!url.hostname.includes(".") || /^\d[\d.]*$/u.test(url.hostname) || /\.(?:local|localhost|internal|lan)$/iu.test(url.hostname)) return;
    return url;
  } catch {
  }
}

// src/shared/web-research.ts
function isNativeWebProvider(provider) {
  return provider === "Codex" || provider === "Claude Code" || provider === "Antigravity";
}
var webSearchQueryLimit = 240;
var leadIn = /^(?:(?:ciao|salve|hello|hi)[,!:.]\s*)?(?:(?:per favore|per piacere|please)[, ]+)?(?:(?:mi\s+)?(?:potresti|puoi|riesci a|can you|could you|would you)\s+)?(?:(?:per favore|per piacere|please)[, ]+)?(?:mi\s+)?/iu;
var lookupPrefix = /^(?:cerc(?:a|ami|are|hi)|trov(?:a|ami|are|i)|recuper(?:a|ami|are|i)|raccogli(?:mi|ere)?|verific(?:a|ami|are|hi)|controll(?:a|ami|are|i)|consult(?:a|are|i)|(?:fai|fare|fammi|esegui|eseguire)\s+(?:(?:una|qualche)\s+)?(?:ricerca|ricerche)|search(?: for)?|find|look up|check|verify|retrieve|gather|collect)\s+/iu;
var online = "(?:online|sul web|nel web|su web|via web|su interne[tr]|in interne[tr]|in rete|sulla rete|on the web|on the internet|the web|the internet|(?:su|on) (?:google|bing|duckduckgo))";
var onlinePrefix = new RegExp(`^${online}\\b[\\s:\u2013\u2014,-]*(?:(?:su|sul|sulla|sui|sulle|per|di|riguardo(?:\\s+(?:a|al|alla))?|about|for|on)\\s+)?`, "iu");
var onlineSuffix = new RegExp(`\\s+${online}$`, "iu");
var browserLead = new RegExp(`^(?:(?:vai|naviga|go)\\s+${online}\\s+(?:e(?: poi)?|and(?: then)?)|(?:usa|utilizza|use)\\s+(?:il web|internet|the web|the internet)\\s+(?:per|to))\\s+`, "iu");
var explicitWebSearch = /^(?:(?:fai|fare|fammi|esegui|eseguire)\s+(?:(?:una|qualche)\s+)?(?:ricerca|ricerche)\s+web|(?:do\s+(?:a\s+)?)?web search)\b[\s:–—,-]*(?:(?:su|sul|sulla|sui|sulle|per|di|riguardo(?:\s+(?:a|al|alla))?|about|for|on)\s+)?/iu;
var trailingLookup = new RegExp(`[.!?;,:]\\s*(?:(?:e|poi|and|then)\\s+)?(?:cerc(?:a|alo|ala)|verific(?:a|alo|ala)|controll(?:a|alo|ala)|look (?:it )?up|check|verify)\\s+${online}[.!?]*$`, "iu");
var documentation = "(?:docs?|documentazione|documentation|manuale|manual|reference)";
var browseDocs = new RegExp(
  `^(?:sfoglia(?:re)?|apri(?:re)?|leggi|leggere|consulta(?:re)?|esplora(?:re)?|approfondisci|approfondire|browse(?: through)?|open|read|explore|go through|dig into)\\s+(?:(?:la|le|il|sua|sue|loro|questa|queste|quella|quelle|the|its|their|these|those|official|technical)\\s+)*${documentation}\\b(?:\\s+(?:ufficial[ei]|tecni(?:c[oa]|che|ci)|online|in dettaglio|in detail)\\b)*`,
  "iu"
);
var browsePurpose = new RegExp("(?:[,.!?;:]\\s+|\\s+(?:e(?:\\s+poi)?|and(?:\\s+then)?|to|in order to|so (?:that )?(?:I|we|you) can|per(?=\\s+\\p{L}+(?:are|ere|ire)\\b))\\s+)", "iu");
var namedDocumentation = /^(?:di|del|della|per|for|of|on)\s+([\p{L}\p{N}][\p{L}\p{N}.+_-]*(?:\s+[\p{L}\p{N}][\p{L}\p{N}.+_-]*){0,5})$/iu;
var privateDocumentation = /\b(?:privat[aeio]?|intern[aeio]|internal|local[ei]?|nostr[oaie]|mi[oaie]|my|our|allegat[oaie]|incollat[oaie]|attached|pasted|password|token|secret|api[_ -]?key)\b/iu;
var documentationPrefix = new RegExp(`^(?:(?:la|le|il|the)\\s+)?(?:(?:ufficiale|official)\\s+)?${documentation}(?:\\s+(?:ufficiale|official|online))*\\s+(?:(?:di|del|della|per|for|of|on)\\s+)?`, "iu");
var documentationSuffix = new RegExp(`\\s+(?:(?:ufficiale|official)\\s+)?${documentation}$`, "iu");
var publicSources = /^(?:(?:il|i|la|le|the|an?|un(?:a)?)\s+)?(?:link ufficial[ei]|official links?|fonti pubbliche|public sources|fonti ufficiali|official sources)\b/iu;
var publicRepository = /^(?:(?:il|i|un|the|an?)\s+)?(?:(?:repo|repos|repository)\s+(?:ufficial[ei]|pubblic[oi])|(?:official|public)\s+(?:repos?|repositor(?:y|ies)))\b/iu;
var githubLookup = /^(?:(?:su|on)\s+GitHub\s+(?:(?:for|per)\s+)?|GitHub\s+for\s+)/iu;
var readRepository = /^(?:leggi|apri|consulta|analizza|ispeziona|read|open|inspect|review)\s+(?:(?:il|the)\s+)?(?:(?:repo(?:sitory)?|readme)\s+(?:(?:di|of|at)\s+)?)?/iu;
var githubAddress = /\bgithub\.com\b/iu;
var repositoryReference = /\bgithub\.com\b|\b(?:su|on|search|find)\s+github\b|\bgithub\s+for\b|\b(?:repo|repos|repository)\s+(?:pubblic[oi]|ufficial[ei])\b|\b(?:public|official)\s+(?:repos?|repositor(?:y|ies))\b/iu;
var privateRepositoryTopic = /(?:^|\s)(?:~?\/|\.\.?\/|[a-z]:[\\/])|[a-z][a-z\d+.-]*:\/\/|(?:api[_-]?key|token|password|secret|authorization)\s*[:=]/iu;
function githubRepository(query) {
  return /^https:\/\/github\.com\/([a-z0-9][a-z0-9-]{0,38}\/(?!\.{1,2}\/?$)[a-z0-9_.-]{1,100})\/?$/iu.exec(query)?.[1];
}
function githubSearchTopic(query) {
  return /^site:github\.com\s+([\s\S]+)$/u.exec(query)?.[1];
}
var documentationQuestionLead = /^(?:qual\s+[èe]\s+(?:(?:il\s+)?(?:sito|link|url)\s+(?:dell['’]|(?:della|del|per)\s+))?|(?:dov['’]è|dove\s+(?:trovo|posso\s+trovare)|where\s+(?:is|can i find))\s+)/iu;
var currentPublicTopic = /^(?:(?:le|la|il|i|the)\s+)?(?:(?:ultim[aei]|latest|recent)\s+(?:notizi[ae]|news|release|version[ei]?|annunci|announcements?)|(?:notizie|news|prezzi|prices|meteo|weather)\s+(?:su|di|per|a|del|delle|for|in|about|of))\b/iu;
var publicQuestion = /^(?:dove (?:si trova(?:no)?|si può comprare)|quando (?:esce|è uscito|si tiene)|where (?:is|are)|when (?:is|was|will))\s+/iu;
var localScope = /\b(?:(?:nel|nello|nella|nei|nelle)\s+(?:(?:mio|nostro|questa|questo)\s+)?(?:repo(?:sitory)?|workspace|progetto|cartell[ae]|file|codice)|(?:in|from|inside)\s+(?:(?:the|my|our|this)\s+)?(?:repo(?:sitory)?|workspace|project|folder|files|codebase)|(?:in questa|in this)\s+chat|localmente|locally)\b/iu;
var privateScope = /\b(?:mio|mia|nostr[oaie]|my|our)\s+(?:repo(?:sitory)?|workspace|progetto|project|cartell[ae]|folders?|director(?:y|ies)|file(?:s)?|codice|codebase|server|computer)\b/iu;
var continuation = /^(?:(?:e|and)(?:\s+(?:poi|then))?|ora|adesso|now)\s+/iu;
var purpose = /\s+(?:perch[eé]|since i|because|so (?:that )?i can)\s+/iu;
var noWeb = /\b(?:senza (?:usare )?(?:il web|internet|cercare online|ricerca web)|non (?:usare (?:il web|internet)|cercare (?:online|sul web|su github))|without (?:(?:using|searching) )?(?:the web|(?:the )?internet|online)|(?:do not|don['’]t) (?:use|search) (?:the web|(?:the )?internet|github|online))\b/iu;
var information = /^(?:(?:tutt[ei] |all )?(?:le|i|la|the) |all )?(?:info(?:rmazioni|rmation)?|dettagli(?: tecnici)?|(?:technical )?details|parametri(?: tecnici)?|(?:specifiche|specifications)|docs?|documentazione|documentation)\s+/iu;
var relatedSubject = /^(?:(?:del|della|delle|dei|sul|sulla|sulle|sui|su (?:quest[oaie]|quell[oaie]))|(?:about|for|of|on) (?:this|that|the))\s+([\p{L}\p{N}.-]+(?:\s+[\p{L}\p{N}.-]+)?)$/iu;
var pronoun = /^(?:su (?:quest[oa]|quell[oa])|(?:about|for|of|on) (?:this|that|it))$/iu;
var documentationBasis = new RegExp(
  `\\s+(?:usando|utilizzando|consultando|in base|basandoti|secondo|con|dalla|using|based on|according to|from)\\s+(?:(?:la|le|il|sua|sue|a|alla|alle|su|sulla|sulle|the|its|their)\\s+)*(?:(?:ufficiale|ufficiali|official)\\s+)?${documentation}(?:\\s+(?:ufficiale|ufficiali|official|online))?[.!?]*$`,
  "iu"
);
var documentationExplanation = /^(?:approfondisci|spieg(?:a|ami|hi)|descriv(?:i|imi)|illustr(?:a|ami)|analizz(?:a|ami)|dig into|go deeper into|explain|describe|tell me more about)\s+(?:(?:come funziona(?:no)?|how)\s+)?/iu;
var subjectWords = (text) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
var referenceWords = /* @__PURE__ */ new Set(["il", "lo", "la", "i", "gli", "le", "questo", "questa", "quello", "quella", "the", "this", "that", "it", "works", "operates"]);
function namesLocalScope(text) {
  return localScope.test(text) || privateScope.test(text);
}
function oneTypo(word, expected) {
  let first = 0;
  while (first < expected.length && word[first] === expected[first]) first++;
  const tail = word.slice(first), correct = expected.slice(first);
  if (tail.length + 1 === correct.length) return tail === correct.slice(1);
  if (tail.length === correct.length + 1) return tail.slice(1) === correct;
  return tail.slice(1) === correct.slice(1) || tail.length >= 2 && tail[0] === correct[1] && tail[1] === correct[0] && tail.slice(2) === correct.slice(2);
}
function documentationTopic(query) {
  const text = query.trim().replace(/[?!.]+$/u, "").replace(onlineSuffix, "");
  const topic = text.replace(documentationPrefix, "").replace(documentationSuffix, "");
  return topic && topic !== text ? topic.trim() : void 0;
}
function publicResearchQuery(research) {
  const prior = research.query?.trim().replace(leadIn, "").replace(continuation, "").replace(lookupPrefix, "").trim();
  return prior && !namesLocalScope(prior) ? prior : void 0;
}
function previousPublicQuery(words, history, browse = false) {
  const intervening = [];
  for (const message of history.slice(-12).reverse()) {
    if (message.role === "user") {
      intervening.push(message.text ?? "");
      if (intervening.length >= (words.length || browse ? 3 : 1)) return;
    }
    const research = message.webResearch;
    if (message.role !== "assistant" || message.status && message.status !== "complete" || !research?.query || !research.sources.length && !isNativeWebProvider(research.provider)) continue;
    const prior = publicResearchQuery(research);
    if (!prior) return;
    if (browse) {
      if (privateRepositoryTopic.test(prior)) return;
      const topic = documentationTopic(prior);
      if (!topic && research.provider !== "Documentation" && !research.sources.some((source) => {
        const url = publicWebUrl(source.url);
        return url && (/\b(?:docs?|documentation|documentazione|reference|manual)\b/iu.test(source.title) || /^(?:docs?|developer[s]?)\./iu.test(url.hostname) || /\/(?:docs?|documentation|reference|manual)(?:\/|\.|$)/iu.test(url.pathname));
      })) return;
      const identifiers = subjectWords(topic ?? prior).filter((word) => word.length > 2 && !referenceWords.has(word));
      if (!intervening.every((text) => continuesDocumentation(text, identifiers))) return;
    }
    if (words.length) {
      const vocabulary = new Set(subjectWords([prior, ...research.sources.map((source) => source.title)].join(" ")));
      if (!words.every((word) => vocabulary.has(word))) return;
    }
    return prior;
  }
}
function continuesDocumentation(text, identifiers) {
  const request = text.trim().replace(leadIn, "").replace(continuation, "").replace(/[?!.]+$/u, "").trim();
  if (!request || namesLocalScope(request) || noWeb.test(request) || /\b(?:cambi(?:a|amo) (?:tema|argomento)|passiamo a|invece|switch to|change (?:topic|subject)|instead)\b/iu.test(request)) return false;
  const browse = browseDocs.exec(request);
  if (browse && !request.slice(browse[0].length).split(browsePurpose, 1)[0].trim()) return true;
  if (/^(?:ok|continua|prosegui|approfondisci|puoi approfondire|più dettagli|continue|go on|tell me more)$/iu.test(request)) return true;
  const words = subjectWords(request);
  return identifiers.some((word) => words.includes(word));
}
function browseDocumentation(request, action, history) {
  if (namesLocalScope(request)) return;
  const tail = request.slice(action.length).split(browsePurpose, 1)[0].trim().replace(/[.!?]+$/u, "");
  if (tail) {
    const topic = namedDocumentation.exec(tail)?.[1];
    if (!topic || privateDocumentation.test(topic) || /\b(?:this|that|quest[oaie]|quell[oaie])\b/iu.test(topic)) return;
    return `documentation for ${topic}`;
  }
  const prior = previousPublicQuery([], history, true);
  return prior && (documentationTopic(prior) ? prior : `documentation for ${prior}`);
}
function referencedWebQuery(query, history) {
  const request = query.split(purpose, 1)[0].replace(/[?!.]+$/u, "").trim();
  const reference = request.replace(information, "");
  if (reference === request || namesLocalScope(request)) return;
  const named = relatedSubject.exec(reference)?.[1];
  if (!named && !pronoun.test(reference)) return;
  const prior = previousPublicQuery(named ? subjectWords(named) : [], history);
  return prior && (documentationTopic(prior) || !documentationTopic(request) ? prior : `documentation for ${prior}`);
}
function documentationFollowup(request, history) {
  if (namesLocalScope(request)) return;
  const basis = documentationBasis.exec(request);
  if (!basis) return;
  const explanation = request.slice(0, basis.index);
  const subject = explanation.replace(documentationExplanation, "").trim();
  if (subject === explanation || !subject) return;
  const words = subjectWords(subject).filter((word) => !referenceWords.has(word));
  const prior = previousPublicQuery(words, history);
  return prior && (documentationTopic(prior) ? prior : `documentation for ${prior}`);
}
function searchParagraphs(text) {
  const paragraphs = [];
  let paragraph;
  let fence;
  let quoted = false;
  let closingQuote;
  for (const line of text.split(/\r\n?|\n/u)) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = void 0;
      continue;
    }
    if (!line.trim()) {
      paragraph = void 0;
      quoted = false;
      continue;
    }
    if (/^\s*>/u.test(line)) quoted = true;
    if (quoted || marker || /^(?: {4}|\t)/u.test(line)) {
      if (!quoted) fence = marker?.[1];
      paragraph = void 0;
      continue;
    }
    const insideQuotation = !!closingQuote;
    for (const match of line.matchAll(/[`"'“”«»‘’]/gu)) {
      const mark = match[0], index = match.index;
      if ((mark === "'" || mark === "\u2019") && new RegExp("\\p{L}", "u").test(line[index - 1] ?? "") && new RegExp("\\p{L}", "u").test(line[index + 1] ?? "")) continue;
      if (closingQuote === mark) {
        closingQuote = void 0;
        continue;
      }
      if (closingQuote || index && !/[\s([{:=>]/u.test(line[index - 1])) continue;
      closingQuote = { "\u201C": "\u201D", "\xAB": "\xBB", "\u2018": "\u2019", '"': '"', "'": "'", "`": "`" }[mark];
    }
    if (insideQuotation || closingQuote) {
      paragraph = void 0;
      continue;
    }
    if (!paragraph) paragraphs.push(paragraph = []);
    paragraph.push(line.trim().replace(/\s+/gu, " "));
  }
  return paragraphs;
}
function webSearchRequest(text, selected, history = []) {
  const normalized2 = text.normalize("NFKC");
  if (selected === false || selected === void 0 && noWeb.test(normalized2.replace(/\s+/gu, " "))) return;
  const paragraphs = searchParagraphs(normalized2).map((lines) => lines.join("\n"));
  for (const paragraph of paragraphs) {
    const request = lookupRequest(paragraph, history);
    if (request) return request;
    if (!/[`"“”«»]|(?<![\p{L}\p{N}])'|'(?![\p{L}\p{N}])/u.test(paragraph)) {
      const secondary = [
        ...splitRequestSteps(paragraph).slice(1),
        ...paragraph.split("\n").slice(1).filter((line) => repositoryReference.test(line))
      ];
      for (const step of secondary) {
        const lookup = lookupRequest(step, history);
        if (lookup) return lookup;
      }
    }
  }
  const selectedText = paragraphs.join("\n");
  if (selectedText.includes("\n") && repositoryReference.test(selectedText)) return;
  if (selected) return lookupRequest(selectedText, history, true);
}
function lookupRequest(text, history, selected = false) {
  const request = text.replace(/\s+/gu, " ").replace(leadIn, "").replace(continuation, "");
  const browsing = browseDocs.exec(request);
  const docs = browsing ? browseDocumentation(request, browsing[0], history) : documentationFollowup(request, history);
  if (docs) return { query: [...docs].slice(0, webSearchQueryLimit).join("").trim(), expandDocumentation: true };
  if (browsing) return;
  const query = requestQuery(text, history, selected);
  if (query) return { query };
}
function webSearchQuery(text, selected, history = []) {
  return webSearchRequest(text, selected, history)?.query;
}
function requestQuery(request, history, selected = false) {
  const userText = request.replace(leadIn, "").replace(continuation, "");
  const firstStep = splitRequestSteps(userText)[0].trim().replace(/[!?]$/u, "");
  const linkSubject = firstStep.replace(readRepository, "");
  if (githubAddress.test(linkSubject) && (linkSubject !== firstStep || selected && /^https?:\/\//iu.test(linkSubject))) {
    const link = linkSubject.split("\n", 1)[0].replace(/\.$/u, "").replace(/#readme$/iu, "");
    return githubRepository(link) ? link : void 0;
  }
  const body = userText.replace(browserLead, "");
  const direct = body.replace(explicitWebSearch, "");
  const question = body.replace(trailingLookup, "");
  const docs = body.replace(documentationQuestionLead, "");
  const asksForDocs = docs !== body && !!documentationTopic(docs) && !namesLocalScope(docs);
  let lookup = direct !== body ? direct : question !== body ? question : asksForDocs ? docs : body.replace(lookupPrefix, "");
  if (lookup === body) {
    const [word] = body.split(" ", 1);
    const tail = body.slice(word.length + 1);
    if (onlinePrefix.test(tail) && ["cerca", "cercami", "cercare", "trova", "search"].some((verb) => oneTypo(word.toLowerCase(), verb))) lookup = tail;
  }
  const isLookup = lookup !== body || body !== userText;
  const subject = splitRequestSteps(isLookup ? lookup : request)[0].replace(/[?!.]+$/u, "").trim();
  let query = subject.replace(onlinePrefix, "").replace(onlineSuffix, "").trim();
  if (githubLookup.test(query) || publicRepository.test(query) || githubSearchTopic(query)) {
    const scoped = githubSearchTopic(query) ?? query.replace(githubLookup, "");
    const topic = scoped.trimStart().split(/\n|[.!?;]\s+|\s+[—–]\s+/u, 1)[0].split(purpose, 1)[0].trim();
    if (namesLocalScope(topic) || /\b(?:current|local)\s+(?:repo(?:sitory)?|workspace|files?|folder|project)\b/iu.test(topic)) return;
    if (githubRepository(topic) && (selected || isLookup)) return topic;
    if (!topic || privateRepositoryTopic.test(topic) || githubAddress.test(topic)) return;
    if (isLookup && githubLookup.test(query))
      return ("site:github.com " + topic).slice(0, webSearchQueryLimit).trim();
    if (githubSearchTopic(query)) return selected || isLookup ? ("site:github.com " + topic).slice(0, webSearchQueryLimit).trim() : void 0;
    query = topic;
  }
  if (githubAddress.test(query) && /(?:@github\.com\b|[?&#][\w.-]+=[^\s]*)/iu.test(query)) return;
  const refersToWeb = query !== subject || body !== userText || direct !== body || question !== body;
  const currentTopic = currentPublicTopic.test(query);
  if (currentTopic) {
    query = query.split(/\n|[.!?;]\s+/u, 1)[0].split(purpose, 1)[0].trim();
    if (namesLocalScope(subject) || privateRepositoryTopic.test(query)) return;
  }
  const publicLookup = !namesLocalScope(query) && (!!documentationTopic(query) || publicSources.test(query) || publicRepository.test(query) || publicQuestion.test(query) || currentTopic);
  const related = isLookup ? referencedWebQuery(query, history) : void 0;
  if (!related && !selected && (!isLookup || !refersToWeb && !publicLookup)) return;
  return [...(related ?? query).replace(/\s+/gu, " ")].slice(0, webSearchQueryLimit).join("").trim() || void 0;
}

// src/shared/terminal-request.ts
function workspaceTerminalRequest(text) {
  const prompt = text.trim();
  if (!prompt || prompt.length > 1e3) return;
  const simple = prompt.replace(/[?.!]+$/u, "").trim();
  const trash = /^(?:(?:per favore|please)[, ]+)?(?:(?:puoi|potresti|can you|could you)\s+)?(?:elimina|cancella|rimuovi|delete|remove)\s+(?:(?:il|la|the)\s+)?(file|cartella|directory|folder)\s+(?:\x60([^\x60]+)\x60|"([^"]+)"|'([^']+)'|([^\s]+))(?:\s+(?:qui|here|nel workspace|in the workspace))?$/iu.exec(simple);
  const entry = trash && (trash[2] ?? trash[3] ?? trash[4] ?? trash[5]);
  if (trash && entry && !/[\x00-\x1f\x7f*?<>|]/u.test(entry))
    return { kind: "trash", path: entry, entryKind: trash[1]?.toLowerCase() === "file" ? "file" : "directory" };
  if (/^(?:quale (?:cartella|directory|workspace) (?:stai usando|è attiv[ao])|in che (?:cartella|directory) (?:sei|stai lavorando)|what is (?:the |your )?(?:current|working) (?:directory|folder)|which (?:directory|folder) are you (?:in|working in))$/iu.test(simple))
    return { kind: "inspect", inspection: "directory" };
  if (/^(?:(?:dimmi|mostrami|controlla|verifica|tell me|show me|check)\s+)?(?:(?:quanto |lo )?spazio (?:libero|disponibile) (?:su disco|sul disco)(?: (?:resta|c['’]è|ha la macchina|ho))?|(?:how much |the )?(?:free|available) disk space(?: (?:is left|is available))?)(?: (?:sulla macchina|sul server|del workspace|nel workspace|in the workspace|on this machine|on this server))?$/iu.test(simple))
    return { kind: "inspect", inspection: "disk-space" };
  if (/^(?:quanto spazio (?:su )?disco (?:libero|disponibile) (?:ha la macchina|c['’]è|rimane)|how much disk space is (?:free|available))$/iu.test(simple))
    return { kind: "inspect", inspection: "disk-space" };
  const match = /^(?:(?:per favore|please)[, ]+)?(?:(?:puoi|potresti|riesci a|can you|could you)\s+)?(?:(?:esegui(?:re)?|lancia(?:re)?|run|execute)(?:\s+(?:da terminale|nel terminale|in the terminal))?\s+(?:(?:il comando|the command)\s+)?|(?:terminal|terminale)\s*:\s*)(.+)$/isu.exec(prompt);
  const supplied = (match?.[1] ?? prompt).trim().replace(/\s+(?:da terminale|nel terminale|nel workspace|nel progetto|nella cartella del progetto|in the terminal|in the workspace|in the project)[?.!]*$/iu, "");
  const command = supplied.replace(/^\x60([^\x60]+)\x60[?.!]?$/u, "$1").trim();
  if (/^(?:ls(?: -1)?|dir)(?: \.)?[?!]?$/iu.test(command)) return { kind: "inspect", inspection: "entries" };
  if (/^pwd[?!]?$/iu.test(command)) return { kind: "inspect", inspection: "directory" };
  if (/^df(?:\s+-h)?(?:\s+\.)?[?!]?$/iu.test(command)) return { kind: "inspect", inspection: "disk-space" };
  const bareDevelopmentCommand = /^(?:(?:npm|pnpm|yarn|bun) (?:test|run [\w:-]+)|cargo test|go test \.\/\.\.\.|pytest|make test)$/u.test(command);
  if (!match && !bareDevelopmentCommand || /[\r\n\x00]/u.test(command) || /^(?:(?:una?|the|a|an) (?:ricerca|search|check)|un controllo|a test)\b/iu.test(command)) return;
  if (/^(?:i test|the tests|tests)(?: (?:del progetto|del workspace|for this project|for this workspace))?[?.!]*$/iu.test(command))
    return { kind: "recipe", command, tests: true };
  const explicitTerminal = /^(?:terminal|terminale)\s*:|\b(?:il comando|the command|da terminale|nel terminale|in the terminal)\b/iu.test(prompt) || supplied.startsWith("`");
  const commandSyntax = /^[\w./-]+$/u.test(command) || /^(?:(?:git|npm|pnpm|yarn|bun|cargo|go|pytest|python3?|node|make|docker|kubectl|curl|wget|df|du|ls|cat|stat|echo|printf|rm|mkdir|touch|uname|systemctl)\s|[\w./-]+\s+[-|&;])/u.test(command);
  if (!explicitTerminal && !commandSyntax) return;
  return { kind: "recipe", command };
}
function terminalFollowup(text) {
  const parts = /^(.*?)\s+(?:e poi|poi|quindi|and then|then)\s+(.+)$/isu.exec(text.trim());
  if (!parts) return;
  const terminal = workspaceTerminalRequest(parts[2]);
  if (terminal && terminal.kind !== "trash") return { prefix: parts[1], terminal };
}

// src/shared/workspace-lookup.ts
function requestText(text) {
  return text.normalize("NFC").trim().replace(/[?!]+$/u, "").trim().replace(/^(?:per favore|please)[, ]+/iu, "").replace(/^(?:puoi|potresti|can you|could you)\s+/iu, "");
}
function workspaceLookup(text) {
  const value2 = requestText(text);
  const files = namedWorkspacePaths(value2);
  const rawContent = /(?:cosa|che cosa) (?:c['’]è scritto|contiene|dice)|(?:what|show)(?:['’]s| is)? (?:written|inside|in it|the (?:file )?contents)|(?:mostra(?:mi)?|dammi|riporta) (?:il )?contenuto/iu.test(value2);
  const bareRead = /^(?:leggi|leggimi|read|open)\s+(?:(?:il|the)\s+file\s+)?[`"']?[^\s`"']+[`"']?[.!?]*$/iu.test(value2);
  const otherWork = /\b(?:analizza|spiega|riassumi|confronta|modifica|scrivi|elimina|esegui|analy[sz]e|explain|summari[sz]e|compare|modify|write|delete|run)\b/iu.test(value2);
  if (files.length === 1 && (rawContent || bareRead) && !otherWork) return { kind: "read", path: files[0] };
  const list = /^(?:(?:mi (?:fai|mostri|dai)|fammi|dammi|mostrami|vorrei|voglio)\s+(?:l['’]|un\s+)?(?:elenco|lista)\s+(?:de[il](?:le)?\s+)?|(?:elenca(?:mi)?|mostra(?:mi)?|lista)\s+(?:(?:tutt[ie]|i|le|gli)\s+)*|(?:list|show)(?: me)?\s+(?:(?:all|the)\s+)*|(?:quali|che)\s+)(?:file(?:s)?(?:\s+(?:e|and)\s+(?:cartelle|folders|directories))?|cartelle|folders|directories)(?:\s+(?:ci sono|contiene|vedi))?(?:\s+(?:di|su|in|nel|nella|della|del|on|from|inside)\s+(?:(?:quest[oa]|questo stesso|this|the|our|il|la)\s+)?(?:server|workspace|home|root|cartella|directory|folder|repository|repo))?\s*[.]?$/iu;
  if (list.test(value2)) return { kind: "list", directory: "." };
  const folder = /^(?:elenca(?:mi)?|mostra(?:mi)?|list|show)(?: me)?\s+(?:i |the )?files?\s+(?:in|sotto|nella cartella|in folder)\s+[`"']?([\p{L}\p{N}_.-]+(?:\/[\p{L}\p{N}_.-]+)*)[`"']?$/iu.exec(value2);
  if (folder && !folder[1].split("/").includes("..")) return { kind: "list", directory: folder[1] };
  const find = /^(?:dove (?:si trova|trovo|posso trovare)|dov['’]è|where (?:is|can i find)|where['’]s|trova(?:mi)?|(?:cerca|find)(?: me)?)\s+(?:(?:il |the )?file\s+)?[`"']?([\p{L}\p{N}_.-]+\.[\p{L}\p{N}_-]+)[`"']?(?:\s+(?:in|su|on)\s+(?:questo|this|the)\s+(?:server|workspace|repo))?$/iu.exec(value2);
  if (find) return { kind: "find", query: find[1] };
}
function workspaceReferenceText(text) {
  return splitRequestSteps(text).map((step) => {
    const url = step.search(/https?:\/\//iu);
    const local = url < 0 ? step : step.slice(0, url);
    if (webSearchQuery(local)) return "";
    return local;
  }).join("\n");
}
function namedWorkspacePaths(text) {
  const matches = workspaceReferenceText(text).matchAll(/(?:^|[\s"'\x60(])((?:[\p{L}\p{N}_.-]+\/)*[\p{L}\p{N}_.-]+\.(?:[cm]?[jt]sx?|py|go|rs|md|mdx|txt|json|ya?ml|toml|ini|cfg|conf|html|css|sql|sh|java|cpp|h))(?=$|[\s"'\x60)?,;:.!])/giu);
  return [...new Set([...matches].map((match) => match[1].replace(/^\.\//u, "")))];
}

// src/shared/intent.ts
function normalized(text) {
  return text.normalize("NFKC").toLocaleLowerCase("it-IT").trim().replace(/[?!.,;:]+$/u, "").replace(/\s+/gu, " ").trimEnd();
}
function asksForChatOnly(value2) {
  return /\b(?:solo|soltanto|unicamente|only|just)\s+(?:(?:qui|here)\s+)?(?:in (?:questa |the )?chat|(?:il |the )?(?:codice|code)\s+(?:qui|here|in chat))\b/u.test(value2) || /\b(?:(?:senza|non) (?:scrivere|creare|modificare|salvare) (?:(?:alcun[ae]?|nessun[ae]?) )?(?:file|cartell[ae])|(?:do not|don't|without) (?:write|create|modify|save|writing|creating|modifying|saving) (?:any )?(?:files|folders|directories))(?=$|[.,;!?])/u.test(value2);
}
var greetingPrefix = /^(?:ciao|salve|buongiorno|buonasera|hey|ehi|hello|hi)[,!:.]\s+/u;
var requestPrefix = /^(?:(?:per favore|per piacere|please)[, ]+)?(?:(?:mi )?(?:potresti|puoi|riesci a|vorrei|voglio|ho bisogno di|can you|could you|i want you to|i need you to)\s+)?/u;
var deliveryAction = /^(?:scriv(?:i|imi|ere)|prepara(?:mi|re)?|redig(?:i|ere)|produ(?:ci|cimi|rre)|esporta(?:mi|re)?|consegna(?:mi|re)?|salva(?:mi|re)?|prepare|draft|export|deliver|produce|save|programm(?:a|ami|are)|fammi|crea(?:mi|re)?|realizza(?:mi|re)?|sviluppa(?:mi|re)?|genera(?:mi|re)?|costrui(?:sci|scimi|re)|implement(?:a|are)?|corregg(?:i|ere)|ripara(?:re)?|modifica(?:re)?|aggiorna(?:re)?|aggiung(?:i|ere)|sistema(?:re)?|refactor(?:izza|are)?|write|make|build|create|code|develop|fix|update|add|modify|generate)\b/u;
var directoryAction = /^(?:(?:mi (?:fai|crei|prepari)|fammi|crea(?:mi|re)?|aggiung(?:i|ere)|prepara(?:mi|re)?|make|create|add)(?: me)? (?:(?:un[ao]?|la|le|a|an|the|new|nuov[ae]) )*(?:cartell[ae]|folders?|director(?:y|ies))\b|mkdir\s+\S)/u;
function requestedOutput(value2) {
  if (asksForChatOnly(value2)) return "inline";
  const request = value2.replace(greetingPrefix, "").replace(requestPrefix, "");
  if (directoryAction.test(request)) return "directory";
  const action = deliveryAction.exec(request) ?? /^mi (?:scrivi|salvi|modifichi|aggiorni|crei|sistemi)\b/u.exec(request);
  if (!action) return;
  const object = request.slice(action[0].length).trimStart();
  if (/^(?:qui in chat|in (?:questa |the )?chat|here in chat|vedere|capire|come funziona|how (?:to|it works))\b/u.test(object)) return "inline";
  const inlineObject = /^(?:me |for me )?(?:un |uno |una |an? |the |il |lo |la |some )?(?:esempio|example|snippet|pseudocodice|pseudocode|poesia|poem|articolo|article|spiegazione|explanation|riassunto|summary|messaggio|message|email)\b/u;
  const destination = /\b(?:nel|nella|in|to|into|as|under) (?:un |una |il |la |the |a |an? )?(?:workspace|worktree|repository|repo|cartella|directory|file|progetto|project)\b/u;
  const artifact = /\b(?:sof(?:t)?ware|program(?:ma|me)?|app(?:licazione|lication)?|gioco|videogioco|game|sito|website|webapp|tool|strumento|script|engine|motore|component(?:e)?|libreria|library|plugin|pacchetto|package|progetto|project|document[oi]|documents?|documentazione|documentation|relazion[ei]|guide?|guida|report(?:s)?|manual[ei]|manuals?|presentazion[ei]|presentations?|slides?|diagramm[ai]|diagrams?|immagin[ei]|images?|tabelle?|tabella|spreadsheet(?:s)?|allegat[oi]|archivi[oi]|archives?|file|funzione|function|classe|class|codice|code|correzione|bug|patch|workspace|worktree|repo(?:sitory)?)\b/u;
  const filename = /(?:^|\s|`)[\w./-]+\.(?:[cm]?[jt]sx?|[ch](?:pp)?|py|rs|go|java|kt|sh|json|toml|ya?ml|md|html|css|sql|txt|rst|csv|pdf|docx|xlsx|pptx|odt|ods|png|jpe?g|webp|svg|zip)\b/u;
  const format = /\b(?:in|formato|as|format) (?:un |una |an? )?(?:pdf|docx|xlsx|pptx|odt|ods|csv|markdown|html|zip|svg|png)\b/u;
  if (format.test(object) || /^(?:(?:un|uno|una|il|lo|la|an?|the) )?(?:pdf|docx|xlsx|pptx|odt|ods|csv|zip|png|svg)\b/u.test(object)) return "workspace";
  if (inlineObject.test(object) && !destination.test(object) && !filename.test(object)) return "inline";
  if (artifact.test(object) || destination.test(object) || filename.test(object) || /^(?:readme|license|dockerfile|makefile|procfile|changelog)\b/u.test(object)) return "workspace";
}
function requestedTurnOutput(value2) {
  if (asksForChatOnly(value2)) return "inline";
  const outputs = splitRequestSteps(value2).map(requestedOutput);
  if (outputs.includes("workspace")) return "workspace";
  if (outputs.includes("directory")) return "directory";
  return outputs[0];
}
function asksForAllDeliveries(text) {
  const value2 = normalized(text);
  return /^(?:(?:per favore|please)[, ]+)?(?:dammi|mostrami|mandami|fammi scaricare|scarica|elenca|riepiloga|dove (?:sono|trovo|posso scaricare)|show(?: me)?|download|list|give me|where (?:are|can i download)) (?:tutt[ie] (?:i |gli |le )?|all (?:the )?)(?:documenti|file|artefatti|allegati|consegne|document[s]?|files|artifacts|deliverables)(?: (?:finali|generati|prodotti|consegnati|della (?:conversazione|chat)|di (?:questa|questa conversazione|questa chat)|from (?:this|the) (?:conversation|chat)|in (?:this|the) (?:conversation|chat)))*$/u.test(value2);
}
function asksForDeliveryReceipt(value2) {
  if (asksForAllDeliveries(value2)) return true;
  if (/^(?:dove (?:lo|li|la|le) scarico|dove posso scaricar(?:lo|li|la|le)|where can i download it|(?:dammi|mandami|mostrami) (?:il|i) link (?:per scaricare|di download) (?:il |la |i |gli |del |della |dei |degli )?(?:progetto|software|gioco|file|artefatti))$/u.test(value2)) return true;
  const location = /^(?:dove (?:sta|sono|si trova(?:no)?|trovo|lo trovo|posso scaricare|hai (?:messo|salvato)|è)|dov['’]è|where (?:is|are|can i (?:find|download)|did you (?:put|save))|where['’]s)\s+/u;
  if (!location.test(value2)) return false;
  return /\b(?:che (?:mi )?(?:avevi|hai) (?:promesso|creato|scritto|consegnato|preparato|generato)|you (?:promised|created|built|wrote|delivered|generated))\b/u.test(value2) || /^(?:(?:il|i|la|gli|lo|the)\s+|l['’])?(?:(?:my|our|mio|mia)\s+)?(?:file|files|documenti|documento|document|documents|guida|relazione|report|progetto|programma|software|gioco|artefatto|artefatti|consegna|risultato|zip|download|project|program|game|artifact|artifacts|deliverable|build)(?: (?:finale|generati|generato|creati|creato|promesso|promessi))?$/u.test(value2.replace(location, ""));
}
function asksToInspectWorkspace(value2) {
  const request = workspaceReferenceText(value2).trim().replace(greetingPrefix, "").replace(requestPrefix, "");
  const inspect2 = /^(?:(?:mi )?(?:leggi|leggimi|apri|aprimi|analizza|ispeziona|esamina|elenca|mostra(?:mi)?|cerc(?:a|ami|hi)|controlla|review|read|open|inspect|analyze|list|show|find)\s+|(?:cosa (?:c['’]è|vedi|contiene)|qual[ei] file (?:ci sono|vedi|trovi)|what(?:'s| is) (?:in|inside)|what files (?:are|do you see))\s+)/u;
  const question = /^(?:dove (?:viene|sono|si trova|è)|come (?:funziona|viene)|spiegami|where (?:is|are|does)|how (?:does|is)|explain)\b/u;
  const isQuestion = !inspect2.test(request);
  if (isQuestion && !question.test(request)) return false;
  const object = request.replace(inspect2, "");
  const scope = /\b(?:workspace|worktree|cartella di lavoro|(?:del|nel|dentro il|in questo|nel nostro) (?:progetto|repo(?:sitory)?)|(?:this|the|our) (?:repo(?:sitory)?|codebase|project)|(?:questa|this) (?:cartella|directory|folder))\b/u;
  const filename = /(?:^|[\s\x60"'\/])[-\w.]+\.(?:[cm]?[jt]sx?|py|go|rs|md|mdx|txt|json|ya?ml|toml|ini|cfg|conf|html|css|sql|sh|java|cpp|h)\b/u;
  if (isQuestion) {
    const location = /\b(?:in (?:this|the|our) (?:workspace|worktree|folder|repository|repo|project|codebase)|(?:in quest[oa]|nel|nella|dentro (?:il|la)) (?:workspace|worktree|repo(?:sitory)?|progetto|cartella))\b/u;
    return filename.test(object) || location.test(object);
  }
  return scope.test(object) || filename.test(object) || /^(?:(?:il|the) )?(?:dockerfile|makefile|readme)\b/u.test(object);
}
function classifyRequest(text, options = {}) {
  const terminal = workspaceTerminalRequest(text);
  if (terminal?.kind === "trash") return { mode: "chat", kind: "work", terminal, reason: "Richiesta di spostare una voce nel cestino della cartella di lavoro." };
  if (options.mode === "mission") return { mode: "mission", kind: "work", reason: "Squadra selezionata esplicitamente." };
  const value2 = normalized(text);
  if (options.serverConversation && options.webSearch !== true && workspaceLookup(text))
    return { mode: "chat", kind: "work", workspaceInspection: true, reason: "Consultazione dei file del server della conversazione." };
  if (!options.attachmentCount && value2.length < 160) {
    if (asksForDeliveryReceipt(value2)) return { mode: "chat", kind: "service", service: "delivery", reason: "Richiesta della consegna registrata nella conversazione." };
    const patterns = [
      ["greeting", /^(?:(?:ciao|salve|buongiorno|buonasera|hey|ehi|hello|hi)(?: yed1z)?(?:[,! ]+)?(?:come (?:stai|va)|how are you)?|come (?:stai|va)|how are you)$/u],
      ["thanks", /^(?:grazie(?: mille| di tutto)?|thank you|thanks|perfetto grazie)$/u],
      ["presence", /^(?:ci sei|sei (?:qui|online|disponibile)|are you there|are you online)$/u],
      ["help", /^(?:aiuto|help|cosa (?:puoi|sai) fare|come funzioni|what can you do)$/u],
      ["status", /^(?:a che punto (?:sei|siamo)|stato(?: della missione| dei lavori| degli agenti)?|come procede|che cosa stai facendo|cosa stai facendo|status|what are you working on)$/u],
      ["models", /^(?:quali modelli (?:hai|ci sono|sono disponibili|sono liberi)|modelli disponibili|which models are available)$/u]
    ];
    for (const [service, pattern] of patterns) {
      if (!pattern.test(value2)) continue;
      if (options.mode === "chat" && options.explicitModel && (service === "greeting" || service === "thanks" || service === "presence"))
        return { mode: "chat", kind: "conversation", reason: "Conversazione con il modello selezionato." };
      return { mode: "chat", kind: "service", service, reason: "Risposta diretta del servizio: nessuna inferenza o esecuzione." };
    }
  }
  if (options.webSearch !== true && workspaceLookup(text))
    return { mode: "chat", kind: "work", workspaceInspection: true, reason: "Consultazione dei file della cartella associata." };
  const search = webSearchQuery(text, void 0, options.webHistory);
  if (search || options.webSearch === true) {
    const followup = terminalFollowup(text);
    if (followup && (webSearchQuery(followup.prefix, void 0, options.webHistory) || options.webSearch === true)) return {
      mode: "chat",
      kind: "work",
      terminal: followup.terminal,
      reason: "Ricerca sul web e lavoro nel terminale della cartella associata."
    };
    const steps = splitRequestSteps(value2);
    const workspaceSteps = search ? steps.filter((step) => !webSearchQuery(step, void 0, options.webHistory)) : steps;
    const asksForWorkspace = workspaceSteps.some((step) => {
      const output3 = requestedOutput(step);
      return output3 === "workspace" || output3 === "directory" || workspaceTerminalRequest(step)?.kind === "recipe";
    });
    if (asksForWorkspace && options.mode !== "chat") return { mode: "mission", kind: "work", reason: options.webSearch === false ? "Richiesta di lavorare nella cartella associata." : "Ricerca sul web e lavoro nella cartella associata." };
    if (asksForWorkspace) return options.workspaceTools ? { mode: "chat", kind: "work", reason: "Ricerca e azioni nel workspace attraverso gli strumenti autorizzati." } : { mode: "chat", kind: "service", service: "delivery-guidance", reason: "Indica come avviare un lavoro nel workspace." };
    if (workspaceSteps.some(asksToInspectWorkspace)) return {
      mode: "chat",
      kind: "work",
      workspaceInspection: true,
      reason: "Ricerca e consultazione dei file della cartella associata."
    };
    if (options.webSearch !== false) return { mode: "chat", kind: "conversation", reason: "Ricerca sul web e risposta in chat." };
  }
  if (terminal) return { mode: "chat", kind: "work", terminal, reason: "Richiesta di lavorare nel terminale della cartella associata." };
  const output2 = requestedTurnOutput(value2);
  if (output2 !== "workspace" && output2 !== "directory" && splitRequestSteps(value2).some(asksToInspectWorkspace))
    return { mode: "chat", kind: "work", workspaceInspection: true, reason: "Consultazione dei file della cartella associata." };
  if (options.mode === "chat") {
    if (output2 === "workspace" || output2 === "directory") return options.workspaceTools ? { mode: "chat", kind: "work", reason: "Azioni nella cartella associata con il modello selezionato." } : { mode: "chat", kind: "service", service: "delivery-guidance", reason: "Indica come avviare un lavoro nel workspace." };
    return { mode: "chat", kind: "conversation", reason: "Conversazione selezionata esplicitamente." };
  }
  if (output2 === "inline") return { mode: "chat", kind: "conversation", reason: "Risposta richiesta in chat." };
  if (output2 === "directory") return { mode: "mission", kind: "work", reason: "Richiesta di creare una cartella nel workspace." };
  if (output2 === "workspace") return { mode: "mission", kind: "work", reason: "Richiesta di creare o modificare un artefatto nel workspace." };
  const configChange = /^(?:cambi(?:a|are)|sostituisc(?:i|imi)|sostituire)\s+(?:(?:un|il|lo|i|la|le)\s+)?(?:file|configurazione|config|impostazion[ei])\b/u;
  if (configChange.test(value2.replace(requestPrefix, ""))) return { mode: "mission", kind: "work", reason: "Richiesta di modificare un file o una configurazione." };
  const directive = /^(?:(?:per favore|per piacere|please)\s+)?(?:(?:puoi|potresti|riesci a|can you|could you)\s+)?(?:implement(?:a|are)?|crea(?:mi|re)?|realizza(?:re)?|sviluppa(?:re)?|corregg(?:i|ere)|sistema(?:re)?|ripara(?:re)?|aggiorna(?:re)?|rifai|riprogetta(?:re)?|refactor(?:izza|are)?|aggiung(?:i|ere)|rimuov(?:i|ere)|modifica(?:re)?|esegui|testa|rilascia|pubblica|distribuisci|deploy|build|fix|create|develop|update|add|remove|ship)\b/u;
  const desiredWork = /^(?:voglio|vorrei|ho bisogno di)\s+(?:che tu\s+)?(?:creare|realizzare|sviluppare|implementare|correggere|aggiornare|rifare|riprogettare|rilasciare)\b/u;
  if (directive.test(value2) || desiredWork.test(value2)) return { mode: "mission", kind: "work", reason: "Richiesta esplicita di modifica o esecuzione." };
  return { mode: "chat", kind: "conversation", reason: "Domanda o conversazione: una risposta, senza pianificazione della squadra." };
}

// vscode/src/extension.ts
var keyName = (endpoint2) => "yed1z.gateway." + (0, import_node_crypto12.createHash)("sha256").update(endpoint2).digest("hex");
var GatewayNotConfigured = class extends Error {
};
var CommandView = class {
  view;
  requests = /* @__PURE__ */ new Map();
  stream;
  configurePromise;
  context;
  hostSubscription;
  editorSessions;
  terminals;
  constructor(context) {
    this.context = context;
    this.editorSessions = new EditorSessions(context);
    this.terminals = new DesktopTerminals(this.editorSessions, (event) => {
      void this.post({ type: "desktop-terminal-event", event });
    });
    this.hostSubscription = vscode6.workspace.onDidChangeWorkspaceFolders(() => {
      void this.postHost();
    });
    const activeEditor = vscode6.window.onDidChangeActiveTextEditor?.(() => {
      void this.postHost();
    });
    if (activeEditor) context.subscriptions.push(activeEditor);
    const trust = vscode6.workspace.onDidGrantWorkspaceTrust?.(() => {
      void this.postHost();
    });
    if (trust) context.subscriptions.push(trust);
    const secretChanges = context.secrets.onDidChange?.((event) => {
      if (event.key === keyName(this.endpoint())) {
        this.terminals.dispose();
        this.editorSessions.dispose();
      }
    });
    if (secretChanges) context.subscriptions.push(secretChanges);
  }
  endpoint() {
    return this.context.globalState.get("yed1z.endpoint", "http://127.0.0.1:8081");
  }
  post(message) {
    return this.view?.webview.postMessage(message);
  }
  async postHost() {
    const folders = (vscode6.workspace.workspaceFolders ?? []).map((folder) => ({
      name: folder.name,
      path: ["file", "vscode-remote"].includes(folder.uri.scheme) ? folder.uri.fsPath : folder.uri.path,
      scheme: folder.uri.scheme
    }));
    const workspace5 = folders.map((folder) => folder.name).join(", ");
    const host2 = vscode6.env.remoteName ? `Host remoto (${vscode6.env.remoteName})` : "Host locale";
    let machine;
    try {
      machine = (0, import_node_os14.hostname)();
    } catch {
    }
    const activeFolder = currentEditorFolder()?.uri.fsPath;
    const identity = vscode6.workspace.isTrusted && runsOnEditorHost() && vscode6.env.remoteName === "ssh-remote" ? await editorMachineIdentity().catch(() => void 0) : void 0;
    const context = {
      endpoint: this.endpoint(),
      host: host2,
      workspace: workspace5,
      scope: "editor",
      folders,
      trusted: vscode6.workspace.isTrusted,
      workspaceHost: runsOnEditorHost(),
      ...identity ? { editorMachineIdentity: identity } : {},
      ...supportsLocalProjectFolders() ? { localFolderPicker: true } : {},
      ...await this.editorSessions.desktop().catch(() => void 0),
      ...activeFolder ? { activeFolder } : {},
      ...machine ? { machine } : {},
      ...vscode6.env.remoteName ? { remoteName: vscode6.env.remoteName } : {}
    };
    return this.post({ type: "host-context", ...context });
  }
  async resolveWebviewView(view) {
    this.view = view;
    const assets = vscode6.Uri.joinPath(this.context.extensionUri, "web");
    const subscription = view.webview.onDidReceiveMessage((raw2) => {
      void this.message(raw2);
    });
    view.onDidDispose(() => {
      subscription.dispose();
      if (this.view === view) {
        this.abortAll();
        this.view = void 0;
      }
    });
    view.webview.options = { enableScripts: true, localResourceRoots: [assets] };
    const raw = Buffer.from(await vscode6.workspace.fs.readFile(vscode6.Uri.joinPath(assets, "index.html"))).toString("utf8");
    const nonce = (0, import_node_crypto12.randomBytes)(18).toString("base64");
    const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${view.webview.cspSource} data:; font-src ${view.webview.cspSource}; style-src ${view.webview.cspSource}; style-src-attr 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'none'; form-action 'none'; base-uri 'none';">`;
    view.webview.html = raw.replace(/<meta\s+http-equiv=["']Content-Security-Policy["'][^>]*>/gi, "").replace(/<head(?:\s[^>]*)?>/i, (match) => match + csp).replace(/(href|src)="(?:\/|\.\/)?(?:assets\/|web\/)?(app\.js|style\.css|favicon\.svg|logo\.png)(\?v=[a-f0-9]{16})?"/g, (_all, attribute, file, version) => `${attribute}="${view.webview.asWebviewUri(vscode6.Uri.joinPath(assets, file))}${version ?? ""}"`).replace(/<script\b/g, `<script nonce="${nonce}"`);
  }
  abortAll() {
    this.terminals.dispose();
    for (const controller of this.requests.values()) controller.abort();
    this.requests.clear();
    this.stream?.abort();
    this.stream = void 0;
  }
  async client() {
    const endpoint2 = this.endpoint(), token = await this.context.secrets.get(keyName(endpoint2));
    if (!token) throw new GatewayNotConfigured("Collega il gateway con URL e chiave.");
    return new GatewayClient(endpoint2, token);
  }
  async openDesktopRoot(path18) {
    const opened = await openVerifiedProjectFolder(await this.editorSessions.desktopPath(path18));
    if (opened === "unchanged") await vscode6.commands.executeCommand("workbench.view.explorer");
    return opened;
  }
  async openProjectFolder(value2) {
    if (typeof value2 !== "string" || !/^[a-zA-Z0-9_-]{1,200}$/u.test(value2)) throw new Error("Progetto non valido.");
    const client = await this.client();
    const linked = await this.editorSessions.folder(client, value2);
    if (linked) return openVerifiedProjectFolder(linked);
    const response = await client.request(
      "POST",
      `/api/projects/${value2}/workspace/editor`,
      { machineIdentity: await editorMachineIdentity() },
      AbortSignal.timeout(35e3)
    );
    const directory = await boundedJson(response);
    if (!response.ok || typeof directory?.path !== "string")
      throw new Error(directory?.error || "La cartella del progetto non \xE8 disponibile da questa finestra. Controlla la connessione Remote SSH.");
    return openVerifiedProjectFolder(directory.path);
  }
  async localProjectFolder(projectId, action) {
    if (!supportsLocalProjectFolders()) throw new Error("Apri YED1Z in una finestra VS Code locale per scegliere una cartella del PC.");
    if (typeof projectId !== "string" || !/^[a-zA-Z0-9_-]{1,200}$/u.test(projectId) || typeof action !== "string" || !["get", "choose", "create", "open"].includes(action)) throw new Error("Progetto o azione non valida.");
    const endpoint2 = this.endpoint(), authKey = keyName(endpoint2), token = await this.context.secrets.get(authKey);
    if (!token) throw new GatewayNotConfigured("Collega il gateway con URL e chiave.");
    const response = await new GatewayClient(endpoint2, token).request(
      "GET",
      `/api/projects/${projectId}/local-editor`,
      void 0,
      AbortSignal.timeout(15e3)
    );
    const access4 = await boundedJson(response);
    if (!response.ok || !access4?.userId) throw new Error(access4?.error || "Progetto non disponibile.");
    const pref = "yed1z.localProjectFolder." + (0, import_node_crypto12.createHash)("sha256").update(JSON.stringify([endpoint2, access4.userId, projectId])).digest("hex");
    const checkSession = async () => {
      if (this.endpoint() !== endpoint2 || await this.context.secrets.get(authKey) !== token) throw new Error("L\u2019accesso a YED1Z \xE8 cambiato. Ripeti la scelta.");
    };
    await checkSession();
    const saved = this.context.globalState.get(pref, void 0);
    if (action === "get") return saved;
    if (action === "open") {
      if (saved) await openLocalProjectFolder(saved);
      return saved;
    }
    if (access4.canChoose !== true) throw new Error("La scelta di una cartella su questo PC richiede un progetto senza destinazione e il permesso di scrittura.");
    const selected = await chooseLocalProjectFolder(action === "create");
    if (selected === void 0) return saved;
    await checkSession();
    await this.context.globalState.update(pref, selected);
    return selected;
  }
  async message(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
    const message = raw;
    if (message.type === "configure") {
      await this.configure();
      return;
    }
    if (message.type === "host-context") {
      await this.postHost();
      return;
    }
    if (message.type === "chooseEditorProjectFolder" && typeof message.id === "string" && message.id.length <= 120) {
      try {
        const expected = message.expectedCurrent;
        if (expected !== void 0 && (typeof expected !== "string" || expected.length > 8192 || expected.includes("\0")))
          throw new Error("Percorso della cartella aperta non valido.");
        const client = await this.client();
        const data = await this.editorSessions.choose(client, expected);
        await this.post({ type: "api.result", id: message.id, ok: true, status: 200, data });
      } catch (error) {
        await this.post({ type: "api.result", id: message.id, ok: false, status: 400, data: { error: error instanceof Error ? error.message : "Scelta cartella non riuscita." } });
      }
      return;
    }
    if (message.type === "claudeHostStatus" && typeof message.id === "string" && message.id.length <= 120) {
      const data = await claudeHostStatus().catch(() => "unknown");
      await this.post({ type: "api.result", id: message.id, ok: true, status: 200, data });
      return;
    }
    if (message.type === "openClaudeSignIn" && typeof message.id === "string" && message.id.length <= 120) {
      try {
        await openClaudeSignIn();
        await this.post({ type: "api.result", id: message.id, ok: true, status: 200 });
      } catch (error) {
        await this.post({ type: "api.result", id: message.id, ok: false, status: 400, data: { error: error instanceof Error ? error.message : "Apertura del terminale non riuscita." } });
      }
      return;
    }
    if ((message.type === "openClaudeSubscription" || message.type === "openCodexSubscription") && typeof message.id === "string" && message.id.length <= 120) {
      try {
        const claude = message.type === "openClaudeSubscription";
        if (message.remoteControl !== void 0 && (!claude || typeof message.remoteControl !== "boolean"))
          throw new Error("Opzione Controllo remoto non valida.");
        const opened = await openPersonalCli(claude ? "claude" : "codex", message.model, message.remoteControl === true);
        await this.post({ type: "api.result", id: message.id, ok: true, status: 200, data: opened });
      } catch (error) {
        await this.post({ type: "api.result", id: message.id, ok: false, status: 400, data: {
          error: error instanceof Error ? error.message : "Apertura del terminale non riuscita."
        } });
      }
      return;
    }
    if (["ideSurfaces", "openIdeSurface", "openControlRoom"].includes(String(message.type)) && typeof message.id === "string" && message.id.length <= 120) {
      try {
        const data = message.type === "ideSurfaces" ? await ideSurfaces() : message.type === "openIdeSurface" ? await openIdeSurface(message.surface) : await openControlRoom(this.endpoint(), message.context);
        await this.post({ type: "api.result", id: message.id, ok: true, status: 200, data });
      } catch (error) {
        await this.post({ type: "api.result", id: message.id, ok: false, status: 400, data: {
          code: error instanceof IdeHandoffError ? error.code : "editor_handoff",
          error: error instanceof IdeHandoffError ? error.message : "Apertura della vista non riuscita."
        } });
      }
      return;
    }
    if (message.type === "openExtensions") {
      await vscode6.commands.executeCommand("workbench.view.extensions");
      return;
    }
    if ((message.type === "desktopPty" || message.type === "desktopFiles") && typeof message.id === "string" && message.id.length <= 120) {
      const view = this.view;
      try {
        const client = await this.client();
        if (!view || this.view !== view || !vscode6.workspace.isTrusted) throw new Error("Apri una finestra attendibile di VS Code.");
        const data = message.type === "desktopPty" ? await this.terminals.request(client, message.target, message.action, message) : await desktopFiles(await this.editorSessions.authorizeDesktopTarget(client, message.target), message.action, message.relativePath, message.cursor);
        if (this.view === view) await this.post({ type: "api.result", id: message.id, ok: true, status: 200, data });
      } catch (error) {
        if (this.view === view) await this.post({
          type: "api.result",
          id: message.id,
          ok: false,
          status: 400,
          data: { code: "desktop_workspace", error: error instanceof Error ? error.message : "Operazione locale non riuscita." }
        });
      }
      return;
    }
    if ((message.type === "editorFolder" || message.type === "importSshConfig" || message.type === "chooseEditorFolder" || message.type === "chooseDesktopWorkspace" || message.type === "openDesktopTerminal" || message.type === "openDesktopRoot" || message.type === "openProjectFolder" || message.type === "localProjectFolder") && typeof message.id === "string" && message.id.length <= 120) {
      try {
        const data = message.type === "localProjectFolder" ? await this.localProjectFolder(message.projectId, message.action) : message.type === "chooseDesktopWorkspace" ? await this.editorSessions.chooseDesktopWorkspace(await this.client(), message.action) : message.type === "openDesktopTerminal" ? await this.editorSessions.openDesktopTerminal(await this.client(), message.target) : message.type === "openDesktopRoot" ? await this.openDesktopRoot(message.path) : message.type === "openProjectFolder" ? await this.openProjectFolder(message.projectId) : message.type === "chooseEditorFolder" ? await chooseEditorFolder() : message.type === "editorFolder" ? await editorFolder(message.interactive !== false) : await importSshConfig();
        await this.post({ type: "api.result", id: message.id, ok: true, status: 200, data });
      } catch (error) {
        await this.post({ type: "api.result", id: message.id, ok: false, status: 400, data: { code: "editor_observation", error: error instanceof Error ? error.message : "Osservazione dell\u2019editor non riuscita." } });
      }
      return;
    }
    if (message.type === "open-portal") {
      await this.openPortal();
      return;
    }
    if (message.type === "openCockpit") {
      const path18 = message.path === "/" ? "/" : "/cockpit";
      await vscode6.env.openExternal(vscode6.Uri.parse(gatewayUrl(this.endpoint()) + path18));
      return;
    }
    if (message.type === "copyText") {
      const id2 = typeof message.id === "string" && message.id.length <= 120 ? message.id : void 0;
      try {
        if (typeof message.text !== "string" || Buffer.byteLength(message.text) > 16e6) throw new Error("Invalid clipboard payload");
        await vscode6.env.clipboard.writeText(message.text);
        if (id2) await this.post({ type: "api.result", id: id2, ok: true, status: 200 });
      } catch {
        if (id2) await this.post({ type: "api.result", id: id2, ok: false, status: 400, data: { code: "clipboard", error: "Copia negli appunti non riuscita." } });
      }
      return;
    }
    if (message.type === "openDiff" && typeof message.text === "string" && Buffer.byteLength(message.text) <= 2e6) {
      const document = await vscode6.workspace.openTextDocument({ language: "diff", content: message.text });
      await vscode6.window.showTextDocument(document, { preview: true });
      return;
    }
    if (message.type === "attachSelection") {
      if (typeof message.requestId === "string") await this.addSelection(message.requestId);
      return;
    }
    if (message.type === "saveFile") {
      try {
        if (typeof message.name !== "string" || typeof message.content !== "string" || Buffer.byteLength(message.content) > 16e6) throw new Error("File da esportare non valido o troppo grande.");
        const name = import_node_path19.default.basename(message.name.replace(/\\/g, "/")).replace(/[\x00-\x1f\x7f]/g, "").slice(0, 180);
        if (!name || name === "." || name === "..") throw new Error("Nome del file non valido.");
        const image = typeof message.mime === "string" && message.mime.startsWith("image/") ? message.mime : void 0;
        if (image && (binaryAttachmentMime(name) !== image || !rasterBytes(message.content, image)))
          throw new Error("Immagine non valida per questo formato.");
        const destination = await vscode6.window.showSaveDialog({ title: "Salva esportazione YED1Z", defaultUri: vscode6.Uri.file(name) });
        if (!destination) {
          await this.post({ type: "savedFile", ok: false, error: "Esportazione annullata." });
          return;
        }
        await vscode6.workspace.fs.writeFile(destination, Buffer.from(message.content, image ? "base64" : "utf8"));
        await this.post({ type: "savedFile", ok: true });
      } catch (error) {
        await this.post({ type: "savedFile", ok: false, error: error instanceof Error ? error.message : "Esportazione non riuscita." });
      }
      return;
    }
    if (message.type === "unsubscribe") {
      this.stream?.abort();
      this.stream = void 0;
      return;
    }
    if (message.type === "subscribe") {
      void this.subscribe(typeof message.after === "number" ? message.after : 0);
      return;
    }
    if (message.type === "cancel-api" && typeof message.id === "string") {
      this.requests.get(message.id)?.abort();
      return;
    }
    if (message.type === "openAuth" && typeof message.url === "string") {
      try {
        const url = new URL(message.url);
        if (url.protocol === "https:" && !url.port && !url.username && !url.password && ["auth.openai.com", "auth0.openai.com", "chatgpt.com", "accounts.google.com"].includes(url.hostname)) await vscode6.env.openExternal(vscode6.Uri.parse(url.href));
      } catch {
      }
      return;
    }
    if (message.type !== "api" && message.type !== "downloadFile" || typeof message.id !== "string" || message.id.length > 120 || this.requests.has(message.id)) return;
    const id = message.id, controller = new AbortController(), timer = setTimeout(() => controller.abort(), gatewayTimeoutMs(message.method, message.path));
    this.requests.set(id, controller);
    try {
      if (this.requests.size > 16) throw new Error("Troppe richieste contemporanee.");
      const endpointPath = apiPath(message.path);
      if (message.type === "downloadFile") {
        if (!isDeliveryDownload(endpointPath) || typeof message.name !== "string") throw new Error("Percorso di download non valido.");
        const name = downloadFilename(message.name);
        const response2 = await (await this.client()).request("GET", endpointPath, void 0, controller.signal);
        if (!response2.ok) {
          const error = await boundedJson(response2).catch(() => ({}));
          await this.post({ type: "api.result", id, ok: false, status: response2.status, data: { error: error?.error ?? "Download non riuscito." } });
          return;
        }
        const bytes = await downloadBytes(response2);
        const destination = await vscode6.window.showSaveDialog({ title: "Salva consegna YED1Z", defaultUri: vscode6.Uri.file(name) });
        controller.signal.throwIfAborted();
        if (destination) await vscode6.workspace.fs.writeFile(destination, bytes);
        await this.post({ type: "api.result", id, ok: true, status: 200 });
        return;
      }
      const method = typeof message.method === "string" ? message.method : "GET";
      if (endpointPath.startsWith("/api/editor-workspaces/")) throw new Error("La connessione ai file appartiene all\u2019host di VS Code.");
      if (method === "POST" && endpointPath === "/api/logout") {
        const endpoint2 = this.endpoint();
        await this.configurePromise;
        if (endpoint2 !== this.endpoint()) throw new Error("Il gateway \xE8 cambiato durante la disconnessione.");
        await this.context.secrets.delete(keyName(endpoint2));
        this.editorSessions.dispose();
        if (endpoint2 === this.endpoint()) this.abortAll();
        await this.post({ type: "api.result", id, ok: true, status: 200 });
        return;
      }
      const personalPreference = method === "PATCH" && ["/api/me/appearance", "/api/me/position"].includes(endpointPath) || method === "POST" && (endpointPath === "/api/me/views" || /^\/api\/me\/deliveries\/[a-zA-Z0-9_-]+\/read$/.test(endpointPath)) || method === "DELETE" && /^\/api\/me\/views\/view_[a-f0-9]{32}$/.test(endpointPath);
      if (method !== "GET" && !vscode6.workspace.isTrusted && !personalPreference) throw new Error("Rendi attendibile il workspace prima di inviare attivit\xE0 o file al gateway.");
      let body = message.body;
      let editorSelection;
      const client = await this.client();
      if (method === "POST" && endpointPath === "/api/conversations/editor") {
        if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Scelta cartella non valida.");
        const { desktopChoice, projectId, ...conversation } = body;
        if (typeof projectId !== "string" || !/^[a-zA-Z0-9_-]{1,200}$/u.test(projectId)) throw new Error("Progetto non valido.");
        const selected = await this.editorSessions.prepareDesktopConversation(client, projectId, desktopChoice);
        body = { ...conversation, projectId, ...selected };
      }
      if (method === "PATCH" && /^\/api\/conversations\/[a-zA-Z0-9_-]+\/editor-folder$/.test(endpointPath)) {
        const input = body;
        if (!input?.projectId || !["choose", "create", "reset"].includes(input.action ?? "")) throw new Error("Selezione cartella non valida.");
        const selected = await this.editorSessions.selectChatFolder(client, input.projectId, input.action);
        if (!selected) {
          await this.post({ type: "api.result", id, ok: true, status: 200, data: { cancelled: true } });
          return;
        }
        body = { ...selected, ...input.expectedWorkspace !== void 0 && { expectedWorkspace: input.expectedWorkspace } };
      }
      if (method === "POST" && body && typeof body === "object" && !Array.isArray(body)) {
        const input = body;
        if (endpointPath === "/api/projects") {
          const { editorFolderChoice, editorDeviceRoot, editorMount: _, editorMountReuse: _reuse, ...project } = input;
          if (editorDeviceRoot === true) {
            editorSelection = await this.editorSessions.prepareDesktop(client);
          } else if (editorFolderChoice !== void 0) {
            const selection = await this.editorSessions.prepare(client, editorFolderChoice);
            if (selection.recommendation) throw new Error("Usa il collegamento al server verificato per questa cartella.");
            editorSelection = selection;
          }
          body = { ...project, ...editorSelection ? { editorMount: editorSelection.mount } : {}, ...editorSelection?.mount.deviceRoot ? { editorMountReuse: true } : {} };
        }
        if (/^\/api\/projects\/[a-zA-Z0-9_-]+\/workspace\/preview$/.test(endpointPath) && input.editorFolderChoice !== void 0) {
          const selection = await this.editorSessions.prepare(client, input.editorFolderChoice);
          if (!selection.recommendation) throw new Error("Il server della cartella deve essere verificato di nuovo.");
          const { binding, editor } = selection.recommendation;
          body = { serverId: binding.serverId, path: editor.path, editor };
        }
        if (endpointPath === "/api/workbench/editor") body = { ...input, editor: await editorFolder(false).catch(() => void 0) ?? null };
        if (/^\/api\/conversations\/[a-zA-Z0-9_-]+\/(?:messages|rewrite)$/.test(endpointPath) && "editorScope" in input) {
          const { editorProjectId, editorRootHint, ...message2 } = input;
          const intent = typeof message2.text === "string" ? classifyRequest(message2.text, {
            webSearch: typeof message2.webSearch === "boolean" ? message2.webSearch : void 0
          }) : void 0;
          const needsExecution = typeof editorProjectId === "string" || message2.mode === "mission" || !!intent?.terminal || !!intent?.workspaceInspection;
          if (editorRootHint !== void 0 && (typeof editorRootHint !== "string" || editorRootHint !== currentEditorFolder()?.uri.fsPath))
            throw new Error("La cartella aperta in VS Code \xE8 cambiata. Controlla la destinazione prima di inviare di nuovo.");
          const execution = typeof editorProjectId === "string" ? await this.editorSessions.connect(client, editorProjectId).catch((error) => {
            if (needsExecution) throw error;
            return null;
          }) : await editorFolder(false).catch(() => void 0) ?? null;
          body = { ...message2, editorScope: execution };
        }
      }
      if ((method === "POST" && ["/api/accounts", "/api/connections"].includes(endpointPath) || method === "PATCH" && /^\/api\/accounts\/[a-zA-Z0-9_-]+$/.test(endpointPath)) && body && typeof body === "object" && !Array.isArray(body)) {
        const account = { ...body };
        if (account.requestSecret === true) {
          const secret = await vscode6.window.showInputBox({ title: "YED1Z \xB7 Chiave del provider", prompt: "La chiave viene inviata al gateway e non entra nel webview.", password: true, ignoreFocusOut: true });
          if (!secret) throw new Error("Inserimento della chiave annullato.");
          account.secret = secret;
        }
        delete account.requestSecret;
        body = account;
      }
      if ((method === "POST" && endpointPath === "/api/git-profiles" || method === "PATCH" && /^\/api\/git-profiles\/[a-zA-Z0-9_-]+$/.test(endpointPath)) && body && typeof body === "object" && !Array.isArray(body)) {
        const profile = { ...body };
        if (profile.requestSecret === true) {
          const token = await vscode6.window.showInputBox({ title: "YED1Z \xB7 Token Git", prompt: "La credenziale viene inviata al gateway configurato e non entra nel webview.", password: true, ignoreFocusOut: true, validateInput: (value2) => value2.length > 16e3 ? "Token troppo lungo." : !value2.trim() ? "Inserisci il token o annulla." : null });
          if (!token?.trim()) throw new Error("Inserimento del token Git annullato.");
          profile.token = token;
        } else if (typeof profile.token === "string" && profile.token !== "") {
          throw new Error("Inserisci il token Git nel campo protetto di VS Code.");
        }
        delete profile.requestSecret;
        body = profile;
      }
      if (method === "POST" && /^\/api\/accounts\/[a-zA-Z0-9_-]+\/login\/respond$/.test(endpointPath) && body && typeof body === "object" && !Array.isArray(body)) {
        const response2 = { ...body };
        if (response2.requestCode === true) {
          const code = await vscode6.window.showInputBox({ title: "YED1Z \xB7 Risposta di autorizzazione", prompt: "Incolla il codice o URL restituito dal provider dopo il login.", password: true, ignoreFocusOut: true, validateInput: (value2) => value2.trim().length > 4096 ? "Risposta troppo lunga." : null });
          if (!code?.trim()) throw new Error("Inserimento del codice annullato.");
          response2.code = code.trim();
        }
        delete response2.requestCode;
        body = response2;
      }
      const response = await client.request(method, endpointPath, body, controller.signal);
      let data;
      try {
        data = await boundedJson(response);
      } catch {
        data = { error: `Il gateway ha risposto HTTP ${response.status}.`, code: "invalid_response" };
      }
      if (method === "GET" && endpointPath.split("?")[0] === "/api/bootstrap" && response.ok && !controller.signal.aborted) {
        const bootstrap = data;
        this.terminals.reconcile(client.endpoint, bootstrap.user, bootstrap);
        if (bootstrap.user && Array.isArray(bootstrap.projects)) this.editorSessions.reconnectDesktop(client, bootstrap.projects, bootstrap.user.id);
      }
      if (response.status === 401) this.terminals.dispose();
      if (editorSelection) {
        if (response.ok) await this.editorSessions.remember(client, data, editorSelection, response.status === 201, response.headers.get("X-Yed1z-Editor-Key-Digest"));
        else if (response.status < 500) await this.editorSessions.discardDesktop(client, editorSelection.mount);
      }
      await this.post({ type: "api.result", id, ok: response.ok, status: response.status, data });
    } catch (error) {
      const status = controller.signal.aborted ? 499 : error instanceof GatewayNotConfigured ? 401 : 502;
      await this.post({ type: "api.result", id, ok: false, status, data: { error: controller.signal.aborted ? "Richiesta interrotta." : error instanceof Error ? error.message : "Gateway non raggiungibile.", code: "host_error" } });
    } finally {
      clearTimeout(timer);
      this.requests.delete(id);
    }
  }
  async subscribe(after) {
    this.stream?.abort();
    const controller = new AbortController();
    this.stream = controller;
    let cursor = Number.isSafeInteger(after) && after >= 0 ? after : 0;
    while (!controller.signal.aborted && this.view) {
      try {
        const response = await (await this.client()).request("GET", `/api/events?after=${cursor}`, void 0, controller.signal);
        if (!response.ok) throw new Error(`Streaming HTTP ${response.status}.`);
        await this.post({ type: "connection", connected: true });
        await consumeEvents(response, (event) => {
          if (Number.isSafeInteger(event.id) && Number(event.id) > cursor) cursor = Number(event.id);
          void this.post({ type: "event", event });
        }, controller.signal);
        if (!controller.signal.aborted) await this.post({ type: "connection", connected: false });
      } catch (error) {
        if (!controller.signal.aborted) await this.post({ type: "connection", connected: false, message: error instanceof Error ? error.message : "Connessione interrotta." });
      }
      if (controller.signal.aborted) break;
      await new Promise((resolve) => {
        const timer = setTimeout(done, 2500);
        function done() {
          controller.signal.removeEventListener("abort", abort);
          resolve();
        }
        function abort() {
          clearTimeout(timer);
          done();
        }
        controller.signal.addEventListener("abort", abort, { once: true });
      });
    }
  }
  async configure() {
    if (this.configurePromise) return this.configurePromise;
    this.configurePromise = this.doConfigure();
    try {
      await this.configurePromise;
    } finally {
      this.configurePromise = void 0;
    }
  }
  async doConfigure() {
    const saved = this.context.globalState.get("yed1z.endpoints", []);
    let value2;
    if (saved.length && typeof vscode6.window.showQuickPick === "function") {
      const choices = saved.map((endpoint3) => ({ label: endpoint3, description: endpoint3 === this.endpoint() ? "Gateway in uso" : "Gateway salvato", endpoint: endpoint3 }));
      const pick = await vscode6.window.showQuickPick([...choices, { label: "Aggiungi un gateway", description: "", endpoint: "" }], { title: "YED1Z \xB7 Gateway dell\u2019editor" });
      if (!pick) return;
      value2 = pick.endpoint || void 0;
    }
    if (!value2) value2 = await vscode6.window.showInputBox({ title: "YED1Z \xB7 Collega Control Room", value: this.endpoint(), prompt: "Indirizzo del portale YED1Z. In Remote SSH, localhost indica l\u2019host remoto dell\u2019estensione.", ignoreFocusOut: true, validateInput: (value3) => {
      try {
        gatewayUrl(value3);
        return null;
      } catch (error) {
        return error.message;
      }
    } });
    if (!value2) return;
    const endpoint2 = gatewayUrl(value2), previous = await this.context.secrets.get(keyName(endpoint2));
    const entered = await vscode6.window.showInputBox({ title: "YED1Z \xB7 Chiave personale", password: true, ignoreFocusOut: true, prompt: previous ? "Lascia vuoto per conservare la chiave salvata." : "La chiave resta in VS Code SecretStorage." });
    if (entered === void 0) return;
    const token = entered || previous;
    if (!token) return;
    try {
      const response = await new GatewayClient(endpoint2, token).request("GET", "/api/bootstrap", void 0, AbortSignal.timeout(15e3));
      if (!response.ok) throw new Error(`Connessione HTTP ${response.status}. Verifica URL e chiave.`);
      await boundedJson(response);
      this.editorSessions.dispose();
      this.abortAll();
      await this.context.secrets.store(keyName(endpoint2), token);
      await this.context.globalState.update("yed1z.endpoint", endpoint2);
      await this.context.globalState.update("yed1z.endpoints", [endpoint2, ...saved.filter((item) => item !== endpoint2)].slice(0, 25));
      await this.postHost();
      await this.post({ type: "configured" });
      void vscode6.window.showInformationMessage("YED1Z \xE8 collegato. Progetti, conversazioni e squadre sono condivisi con il portale.");
    } catch (error) {
      void vscode6.window.showErrorMessage(error instanceof Error ? error.message : "Gateway non raggiungibile.");
    }
  }
  async addSelection(requestId) {
    if (!vscode6.workspace.isTrusted) {
      void vscode6.window.showErrorMessage("Rendi attendibile il workspace prima di trasferire una selezione.");
      return;
    }
    const editor = vscode6.window.activeTextEditor;
    if (!editor || editor.selection.isEmpty) return;
    const content = editor.document.getText(editor.selection);
    if (Buffer.byteLength(content) > 1e6) {
      void vscode6.window.showErrorMessage("La selezione supera 1 MB.");
      return;
    }
    await vscode6.commands.executeCommand("haloforge.chat.focus");
    await this.post({
      type: "selection",
      name: vscode6.workspace.asRelativePath(editor.document.uri),
      content,
      ...requestId !== void 0 && { requestId }
    });
  }
  async openPortal() {
    await vscode6.env.openExternal(vscode6.Uri.parse(gatewayUrl(this.endpoint()) + "/control"));
  }
  dispose() {
    this.hostSubscription.dispose();
    this.editorSessions.dispose();
    this.abortAll();
  }
};
function activate(context) {
  const view = new CommandView(context);
  context.subscriptions.push(
    view,
    vscode6.window.registerWebviewViewProvider("haloforge.chat", view, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode6.commands.registerCommand("haloforge.open", () => vscode6.commands.executeCommand("haloforge.chat.focus")),
    vscode6.commands.registerCommand("yed1z.configure", () => view.configure()),
    vscode6.commands.registerCommand("haloforge.addSelection", () => view.addSelection()),
    vscode6.commands.registerCommand("yed1z.openPortal", () => view.openPortal())
  );
}
function deactivate() {
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  CommandView,
  activate,
  deactivate
});
