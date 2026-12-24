// src/node-bridge.ts
import { createServer as createServer2 } from "node:http";
import { timingSafeEqual as timingSafeEqual2, createHash as createHash5 } from "node:crypto";
import { existsSync as existsSync2, readFileSync as readFileSync3, realpathSync as realpathSync3 } from "node:fs";
import { homedir } from "node:os";
import path3 from "node:path";
import { Readable as Readable2, Transform, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";

// src/adapters/vendor/providers/transport.ts
import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
var DENIED_HOSTS = /* @__PURE__ */ new Set(["metadata.google.internal", "metadata", "instance-data", "metadata.tencentyun.com"]);
var resolveAll = (hostname3) => dnsLookup(hostname3, { all: true, verbatim: true });
function ipv4Forbidden(bytes) {
  const [a, b, c, d] = bytes;
  return a === 0 || a >= 224 || a === 169 && b === 254 || a === 100 && b === 100 && c === 100 && d === 200;
}
function ipv6Bytes(address) {
  let text = address.toLowerCase();
  if (text.includes(".")) {
    const tail2 = text.slice(text.lastIndexOf(":") + 1).split(".").map(Number);
    text = text.slice(0, text.lastIndexOf(":") + 1) + (tail2[0] << 8 | tail2[1]).toString(16) + ":" + (tail2[2] << 8 | tail2[3]).toString(16);
  }
  const [left, right] = text.split("::");
  const head = left ? left.split(":") : [], tail = right ? right.split(":") : [];
  const fields = right !== void 0 ? [...head, ...Array(8 - head.length - tail.length).fill("0"), ...tail] : head;
  return fields.flatMap((field) => {
    const n = Number.parseInt(field, 16);
    return [n >> 8, n & 255];
  });
}
function assertAllowedAddress(address) {
  const version = isIP(address);
  if (!version || address.includes("%")) throw new Error("Endpoint resolved to an invalid or scoped address.");
  if (version === 4) {
    if (ipv4Forbidden(address.split(".").map(Number))) throw new Error("Endpoint resolved to a reserved metadata or non-unicast address.");
    return;
  }
  const bytes = ipv6Bytes(address);
  const zero = bytes.every((n) => n === 0);
  const loopback = bytes.slice(0, 15).every((n) => n === 0) && bytes[15] === 1;
  if (loopback) return;
  const mapped = bytes.slice(0, 10).every((n) => n === 0) && bytes[10] === 255 && bytes[11] === 255;
  const compatible = bytes.slice(0, 12).every((n) => n === 0);
  const translated = bytes.slice(0, 8).every((n) => n === 0) && bytes[8] === 255 && bytes[9] === 255 && bytes[10] === 0 && bytes[11] === 0;
  const nat64 = bytes[0] === 0 && bytes[1] === 100 && bytes[2] === 255 && bytes[3] === 155 && bytes.slice(4, 12).every((n) => n === 0);
  const awsMetadata = bytes[0] === 253 && bytes[1] === 0 && bytes[2] === 14 && bytes[3] === 194 && bytes.slice(4, 14).every((n) => n === 0) && bytes[14] === 2 && bytes[15] === 84;
  const googleMetadata = bytes[0] === 253 && bytes[1] === 32 && bytes[2] === 0 && bytes[3] === 206 && bytes.slice(4, 14).every((n) => n === 0) && bytes[14] === 2 && bytes[15] === 84;
  if (zero || bytes[0] === 255 || bytes[0] === 254 && (bytes[1] & 192) === 128 || awsMetadata || googleMetadata || (mapped || compatible || translated || nat64) && ipv4Forbidden(bytes.slice(12))) {
    throw new Error("Endpoint resolved to a reserved metadata or non-unicast address.");
  }
}
function pinnedLookup(resolve = resolveAll) {
  const cache = /* @__PURE__ */ new Map();
  return (hostname3, options, callback) => {
    const normalized = hostname3.toLowerCase().replace(/\.$/, "");
    let pending = cache.get(normalized);
    if (!pending) {
      pending = Promise.resolve().then(async () => {
        if (DENIED_HOSTS.has(normalized)) throw new Error("Reserved metadata hostname is not an inference endpoint.");
        const rows = await resolve(hostname3);
        if (!rows.length || rows.length > 128) throw new Error("Endpoint DNS returned no usable address set.");
        for (const row of rows) {
          assertAllowedAddress(row.address);
          if (isIP(row.address) !== row.family) throw new Error("Endpoint DNS returned an invalid address family.");
        }
        return rows.map((row) => ({ address: row.address, family: row.family }));
      });
      cache.set(normalized, pending);
    }
    void pending.then((rows) => {
      const family = options.family === "IPv4" ? 4 : options.family === "IPv6" ? 6 : options.family;
      const selected = family ? rows.filter((row) => row.family === family) : rows;
      if (!selected.length) throw new Error("Endpoint has no address in the requested family.");
      if (options.all) callback(null, selected);
      else callback(null, selected[0].address, selected[0].family);
    }).catch((error) => callback(error instanceof Error ? error : new Error("Endpoint DNS lookup failed."), "", 0));
  };
}
function pinnedFetch(input, init = {}, transport = {}) {
  const url2 = new URL(input);
  if (!["http:", "https:"].includes(url2.protocol) || url2.username || url2.password) return Promise.reject(new Error("Provider URL must use HTTP(S) without embedded credentials."));
  const hostname3 = url2.hostname.replace(/^\[|\]$/g, "");
  try {
    if (DENIED_HOSTS.has(hostname3.toLowerCase().replace(/\.$/, ""))) throw new Error("Reserved metadata hostname is not an inference endpoint.");
    if (isIP(hostname3)) assertAllowedAddress(hostname3);
    init.signal?.throwIfAborted();
  } catch (error) {
    return Promise.reject(error);
  }
  return new Promise((resolve, reject) => {
    const headers = new Headers(init.headers);
    headers.set("host", url2.host);
    headers.set("accept-encoding", "identity");
    headers.set("connection", "close");
    headers.delete("transfer-encoding");
    headers.set("content-length", String(Buffer.byteLength(init.body ?? "")));
    const options = {
      method: init.method ?? "GET",
      headers: Object.fromEntries(headers),
      agent: false,
      lookup: pinnedLookup(transport.resolve),
      signal: init.signal,
      ...url2.protocol === "https:" ? {
        servername: isIP(hostname3) ? void 0 : hostname3,
        ...transport.ca ? { ca: transport.ca } : {},
        rejectUnauthorized: true
      } : {}
    };
    const request = (url2.protocol === "https:" ? httpsRequest : httpRequest)(url2, options, (response) => {
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400 && init.redirect !== "manual") {
        response.destroy();
        reject(new Error("Provider redirects are not followed. Configure the final inference endpoint."));
        return;
      }
      if (status < 200 || status > 599) {
        response.destroy();
        reject(new Error("Provider returned an unsupported HTTP status."));
        return;
      }
      try {
        const responseHeaders = new Headers();
        for (let i = 0; i < response.rawHeaders.length; i += 2) responseHeaders.append(response.rawHeaders[i], response.rawHeaders[i + 1]);
        let stream = response;
        const encoding = (responseHeaders.get("content-encoding") ?? "identity").trim().toLowerCase();
        if (encoding && encoding !== "identity") {
          const decompressor = encoding === "gzip" ? createGunzip() : encoding === "deflate" ? createInflate() : encoding === "br" ? createBrotliDecompress() : void 0;
          if (!decompressor) throw new Error("Provider returned an unsupported content encoding.");
          response.on("error", (error) => decompressor.destroy(error));
          decompressor.on("close", () => response.destroy());
          stream = response.pipe(decompressor);
          responseHeaders.delete("content-encoding");
          responseHeaders.delete("content-length");
        }
        if (status === 204 || status === 205 || init.method === "HEAD") {
          response.resume();
          resolve(new Response(null, { status, statusText: response.statusMessage, headers: responseHeaders }));
        } else {
          const body2 = Readable.toWeb(stream, transport.boundedBody ? {
            strategy: { highWaterMark: 1024 * 1024, size: (chunk) => chunk.byteLength }
          } : void 0);
          resolve(new Response(body2, { status, statusText: response.statusMessage, headers: responseHeaders }));
        }
      } catch (error) {
        response.destroy();
        reject(error);
      }
    });
    request.on("error", reject);
    request.end(init.body ?? "");
  });
}

// src/adapters/vendor/providers/limits.ts
var MAX_DELAY = 366 * 864e5;

// src/adapters/http-utils.ts
var record = (value2) => value2 !== null && typeof value2 === "object" && !Array.isArray(value2) ? value2 : {};
var AdapterError = class extends Error {
  status;
  quota;
  providerCode;
  constructor(message, status, quota, providerCode) {
    super(message);
    this.name = "AdapterError";
    this.status = status;
    this.quota = quota;
    this.providerCode = providerCode;
  }
};
async function readBoundedText(response, signal, max) {
  if (!response.body) throw new AdapterError("Provider returned an empty body.", response.status);
  let size = 0;
  const chunks = [];
  const reader = response.body.getReader();
  let done = false;
  try {
    while (true) {
      signal.throwIfAborted();
      const item = await reader.read();
      if (item.done) {
        done = true;
        break;
      }
      size += item.value.length;
      if (size > max) throw new AdapterError("Provider response exceeds the size limit.");
      chunks.push(item.value);
    }
    return Buffer.concat(chunks).toString("utf8");
  } finally {
    if (!done) await reader.cancel().catch(() => {
    });
    reader.releaseLock();
  }
}
async function readJSON(response, signal, max = 16 * 1024 * 1024) {
  const text = await readBoundedText(response, signal, max);
  try {
    return JSON.parse(text);
  } catch {
    throw new AdapterError("Provider returned malformed JSON.", response.status);
  }
}

// src/adapters/speculative-counts.ts
function speculativeCounts(text) {
  const samples = /* @__PURE__ */ new Map();
  for (const line of text.split(/\r?\n/)) {
    const match = /^llamacpp:spec_decode_num_(accepted_tokens|draft_tokens)_total\s+(\S+)(?:\s+\d+)?\s*$/.exec(line);
    if (!match) continue;
    const n = Number(match[2]);
    if (samples.has(match[1]) || !/^(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/.test(match[2]) || !Number.isSafeInteger(n) || n < 0) return;
    samples.set(match[1], n);
  }
  const accepted = samples.get("accepted_tokens"), drafted = samples.get("draft_tokens");
  if (accepted === void 0 || drafted === void 0 || drafted === 0 || accepted > drafted) return;
  return { accepted, drafted, percent: 100 * accepted / drafted };
}

// src/adapters/local-telemetry.ts
import { readFile, readdir, statfs } from "node:fs/promises";
import { hostname, totalmem, freemem, networkInterfaces } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
var exec = promisify(execFile);
var numeric = (value2, divisor = 1) => {
  const n = Number(value2.trim());
  return value2.trim() && Number.isFinite(n) && n >= 0 ? n / divisor : void 0;
};
async function value(file, divisor = 1) {
  try {
    return numeric(await readFile(file, "utf8"), divisor);
  } catch {
    return;
  }
}
async function dirs(root) {
  try {
    return await readdir(root);
  } catch {
    return [];
  }
}
async function cpuCounters() {
  try {
    const fields = (await readFile("/proc/stat", "utf8")).split("\n")[0].trim().split(/\s+/).slice(1).map(Number);
    if (fields.length < 8 || fields.some((n) => !Number.isFinite(n))) return;
    return { total: fields.slice(0, 8).reduce((a, b) => a + b, 0), idle: fields[3] + fields[4] };
  } catch {
    return;
  }
}
async function gpuSysfs(drmRoot = "/sys/class/drm") {
  const result = [];
  for (const name of (await dirs(drmRoot)).filter((name2) => /^card\d+$/.test(name2)).slice(0, 16)) {
    const root = join(drmRoot, name, "device");
    let vendor = "";
    try {
      vendor = (await readFile(join(root, "vendor"), "utf8")).trim();
    } catch {
      continue;
    }
    if (vendor !== "0x1002") continue;
    const sensors = await dirs(join(root, "hwmon"));
    const hwmon = sensors[0] ? join(root, "hwmon", sensors[0]) : void 0;
    const [utilization, memoryUsedBytes, memoryTotalBytes, temperatureC, powerWatts] = await Promise.all([
      value(join(root, "gpu_busy_percent")),
      value(join(root, "mem_info_vram_used")),
      value(join(root, "mem_info_vram_total")),
      hwmon ? value(join(hwmon, "temp1_input"), 1e3) : void 0,
      hwmon ? value(join(hwmon, "power1_average"), 1e6) : void 0
    ]);
    let clockMHz;
    if (hwmon) {
      for (const label of (await dirs(hwmon)).filter((f) => /^freq\d+_label$/.test(f))) {
        if ((await readFile(join(hwmon, label), "utf8").catch(() => "")).trim().toLowerCase() === "sclk")
          clockMHz = await value(join(hwmon, label.replace("_label", "_input")), 1e6);
        if (clockMHz !== void 0) break;
      }
    }
    if (clockMHz === void 0) {
      const table = await readFile(join(root, "pp_dpm_sclk"), "utf8").catch(() => "");
      const active2 = /^\s*\d+:\s*([\d.]+)\s*MHz\s+\*\s*$/im.exec(table);
      if (active2) clockMHz = numeric(active2[1]);
    }
    result.push({ name: `AMD ${name}`, vendor: "amd", utilization, memoryUsedBytes, memoryTotalBytes, temperatureC, powerWatts, clockMHz });
  }
  return result;
}
async function readHwmon(hwmonRoot = "/sys/class/hwmon") {
  let cpuTempC, nvmeCompositeC, fanRpm;
  for (const directory of (await dirs(hwmonRoot)).sort().slice(0, 64)) {
    const root = join(hwmonRoot, directory);
    const sensor = (await readFile(join(root, "name"), "utf8").catch(() => "")).trim();
    if (!sensor) continue;
    const files = await dirs(root);
    if (sensor === "nvme" || ["coretemp", "k10temp", "zenpower", "cpu_thermal"].includes(sensor)) {
      for (const input of files.filter((f) => /^temp\d+_input$/.test(f)).slice(0, 32)) {
        if (sensor === "nvme") {
          const label = await readFile(join(root, input.replace("_input", "_label")), "utf8").catch(() => "");
          if (label.trim().toLowerCase() !== "composite") continue;
        }
        const c = await value(join(root, input), 1e3);
        if (c === void 0 || c > 150) continue;
        if (sensor === "nvme") nvmeCompositeC = Math.max(nvmeCompositeC ?? c, c);
        else cpuTempC = Math.max(cpuTempC ?? c, c);
      }
    }
    if (fanRpm === void 0 && !["amdgpu", "nouveau", "nvidia", "nvme"].includes(sensor)) {
      for (const input of files.filter((f) => /^fan\d+_input$/.test(f)).sort()) {
        const rpm = await value(join(root, input));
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
  const result = await exec("nvidia-smi", ["--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total,power.draw,clocks.current.sm,fan.speed", "--format=csv,noheader,nounits"], { timeout: 2500, maxBuffer: 64 * 1024, signal, env: { PATH: "/usr/local/bin:/usr/bin:/bin" } });
  return result.stdout.trim().split("\n").filter(Boolean).slice(0, 16).flatMap((line) => {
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
  const addresses = networkInterfaces();
  const names = (await dirs("/sys/class/net")).filter((name) => name !== "lo" && /^[A-Za-z0-9_.:@-]{1,64}$/.test(name)).slice(0, 128);
  return await Promise.all(names.map(async (name) => {
    const root = join("/sys/class/net", name), result = { name };
    const observedAddresses = [...new Set((addresses[name] ?? []).map((row) => row.cidr ?? row.address).filter(Boolean))];
    if (observedAddresses.length) result.addresses = observedAddresses.slice(0, 32);
    let state = "";
    try {
      state = (await readFile(join(root, "operstate"), "utf8")).trim();
    } catch {
    }
    if (state === "up") result.up = true;
    else if (["down", "notpresent", "lowerlayerdown", "dormant"].includes(state)) result.up = false;
    else {
      const carrier = await value(join(root, "carrier"));
      if (carrier === 0 || carrier === 1) result.up = carrier === 1;
    }
    try {
      const mac = (await readFile(join(root, "address"), "utf8")).trim();
      if (/^(?:[a-f0-9]{2}:){5}[a-f0-9]{2}$/i.test(mac)) result.mac = mac;
    } catch {
    }
    const [speed, rx, tx, rxErrors, txErrors] = await Promise.all([
      value(join(root, "speed")),
      value(join(root, "statistics", "rx_bytes")),
      value(join(root, "statistics", "tx_bytes")),
      value(join(root, "statistics", "rx_errors")),
      value(join(root, "statistics", "tx_errors"))
    ]);
    if (speed !== void 0) result.speedMbps = speed;
    for (const [key, n] of [["rxBytes", rx], ["txBytes", tx], ["rxErrors", rxErrors], ["txErrors", txErrors]]) {
      if (n !== void 0 && Number.isSafeInteger(n)) result[key] = n;
    }
    return result;
  }));
}
async function collectLocalTelemetry(signal) {
  signal?.throwIfAborted();
  const totalBytes = totalmem(), freeBytes = freemem();
  const result = { schema: "yed1z.telemetry.v1", hostname: hostname(), observedAt: (/* @__PURE__ */ new Date()).toISOString(), cpu: {}, memory: { totalBytes, usedBytes: Math.max(0, totalBytes - freeBytes) }, gpus: [], errors: [] };
  try {
    const info = await readFile("/proc/meminfo", "utf8");
    const total = /^MemTotal:\s+(\d+)\s+kB$/m.exec(info), available = /^MemAvailable:\s+(\d+)\s+kB$/m.exec(info);
    if (total && available) result.memory = { totalBytes: Number(total[1]) * 1024, usedBytes: Math.max(0, Number(total[1]) - Number(available[1])) * 1024 };
  } catch {
  }
  const first = await cpuCounters();
  const sampling = (async () => {
    if (!first) return;
    await new Promise((resolve) => setTimeout(resolve, 120));
    const second = await cpuCounters();
    const delta = second ? second.total - first.total : 0;
    if (second && delta > 0) result.cpu.utilization = Math.max(0, Math.min(100, (1 - (second.idle - first.idle) / delta) * 100));
  })();
  const [nv, amd] = await Promise.allSettled([nvidia(signal), gpuSysfs()]);
  if (nv.status === "fulfilled") result.gpus.push(...nv.value);
  if (amd.status === "fulfilled") result.gpus.push(...amd.value);
  if (!result.gpus.length) result.errors.push("gpu_sensor_unavailable");
  const sensors = await readHwmon();
  result.cpu.temperatureC = sensors.cpuTempC;
  if (sensors.fanRpm !== void 0) result.cooling = { fanRpm: sensors.fanRpm };
  result.disk = { nvmeCompositeC: sensors.nvmeCompositeC };
  try {
    const info = await statfs("/");
    result.disk.totalBytes = info.blocks * info.bsize;
    result.disk.usedBytes = (info.blocks - info.bfree) * info.bsize;
  } catch {
    result.errors.push("disk_sensor_unavailable");
  }
  try {
    result.network = await network();
    if (!result.network.length) result.errors.push("network_sensor_unavailable");
  } catch {
    result.errors.push("network_sensor_unavailable");
  }
  await sampling;
  signal?.throwIfAborted();
  result.observedAt = (/* @__PURE__ */ new Date()).toISOString();
  return result;
}

// src/execution/process.ts
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
var MAX_OUTPUT = 96e3;
var GATED_PROCESS = 'const fs=require("node:fs"),cp=require("node:child_process");if(fs.readFileSync(3,"utf8")!=="execute")process.exit(125);const a=JSON.parse(process.argv[1]),n=Number(process.argv[2]||0);const p=cp.spawn(a[0],a.slice(1),{stdio:["inherit","inherit","inherit","ignore",...Array.from({length:n},(_,i)=>4+i)],shell:false});p.on("error",e=>{console.error(e.message);process.exit(127)});p.on("exit",(code,signal)=>{if(signal)process.kill(process.pid,signal);else process.exit(code??1)});';
function cleanEnvironment() {
  const env = {};
  for (const key of ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TMPDIR", "SystemRoot", "COMSPEC", "PATHEXT"]) {
    if (process.env[key] !== void 0) env[key] = process.env[key];
  }
  env.GIT_TERMINAL_PROMPT = "0";
  env.GIT_CONFIG_NOSYSTEM = "1";
  return env;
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
    if (options.directServerPath) {
      environment.PATH = options.directServerPath;
      delete environment.GIT_CONFIG_NOSYSTEM;
    }
    for (const [key, value2] of Object.entries(options.artifactEnvironment ?? {})) {
      if (!/^YED1Z_(?:ARTIFACT|PREVIOUS_ARTIFACT)_[A-Z_]+$/u.test(key) || typeof value2 !== "string" || value2.includes("\0") || value2.length > 16384) throw new Error("Invalid artifact environment.");
      environment[key] = value2;
    }
    const child = spawn(options.onProcess ? process.execPath : argv[0], options.onProcess ? ["-e", GATED_PROCESS, JSON.stringify(argv), String(options.passFiles?.length ?? 0)] : argv.slice(1), {
      cwd: options.cwd,
      shell: false,
      env: environment,
      windowsHide: true,
      detached: process.platform !== "win32",
      stdio: ["pipe", "pipe", "pipe", options.onProcess ? "pipe" : "ignore", ...options.passFiles ?? []]
    });
    let output = "", size = 0, timedOut = false, cancelled = false, stopping = false;
    const digest2 = createHash("sha256");
    const append = (chunk) => {
      size += chunk.length;
      digest2.update(chunk);
      const text = chunk.toString("utf8");
      output = (output + text).slice(-MAX_OUTPUT);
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
        output,
        exitCode: code,
        signal,
        timedOut,
        cancelled,
        truncated: size > MAX_OUTPUT,
        outputSha256: digest2.digest("hex"),
        startedAt,
        finishedAt: (/* @__PURE__ */ new Date()).toISOString()
      });
    });
    child.stdin.end(options.input ?? "");
    if (options.signal.aborted) onAbort();
  });
}

// src/cuda-pressure.ts
import { isAbsolute as isAbsolute2 } from "node:path";

// src/cuda-hardware.ts
import { execFile as execFile2 } from "node:child_process";
import { readFileSync as readFileSync2, readlinkSync as readlinkSync2 } from "node:fs";
import { hostname as hostname2 } from "node:os";
import { basename } from "node:path";
import { promisify as promisify2 } from "node:util";

// src/native-process.ts
import { readFileSync, readdirSync, readlinkSync } from "node:fs";
function identity(pid) {
  if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid <= 0)
    return;
  try {
    const stat = readFileSync("/proc/" + pid + "/stat", "utf8");
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    if (fields[0] === "Z")
      return;
    return { pid, start: fields[19] };
  } catch {
    return;
  }
}
function sameProcess(a, b) {
  return Boolean(b && a.pid === b.pid && a.start === b.start);
}
function sockets(port) {
  const matches = /* @__PURE__ */ new Set();
  for (const table of ["tcp", "tcp6"]) {
    const lines = readFileSync("/proc/net/" + table, "utf8").trim().split("\n").slice(1);
    for (const line of lines) {
      const fields = line.trim().split(/\s+/);
      if (fields[3] === "0A" && parseInt(fields[1].split(":")[1], 16) === port)
        matches.add("socket:[" + fields[9] + "]");
    }
  }
  return matches;
}
function listenerOwned(port, process2) {
  if (!sameProcess(process2, identity(process2.pid)))
    return false;
  try {
    const sock = sockets(port), dir = "/proc/" + process2.pid + "/fd/";
    return sock.size > 0 && readdirSync(dir).some((fd) => {
      try {
        return sock.has(readlinkSync(dir + fd));
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}
function closedListener(port) {
  try {
    return sockets(port).size === 0;
  } catch {
    return false;
  }
}
function taskIdentity(pid, tid) {
  try {
    const stat = readFileSync("/proc/" + pid + "/task/" + tid + "/stat", "utf8");
    return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19];
  } catch {
    return;
  }
}

// src/cuda-hardware.ts
var run = promisify2(execFile2);
async function nvidia2(query, signal) {
  return (await run("/usr/bin/nvidia-smi", [query, "--format=csv,noheader,nounits"], {
    signal,
    timeout: 500,
    killSignal: "SIGKILL",
    maxBuffer: 8192,
    encoding: "utf8",
    env: { PATH: "/usr/bin:/bin", LC_ALL: "C" }
  })).stdout.trim();
}
function natural(s) {
  if (!s || !/^\d+$/.test(s) || !Number.isSafeInteger(Number(s))) throw new Error("CUDA counter unavailable");
  return Number(s);
}
function gpuMemory(line) {
  const [name, ...values] = line.split(",").map((s) => s.trim());
  if (name !== "NVIDIA GeForce RTX 3090" || values.length !== 6) throw new Error("CUDA device mismatch");
  const [totalMiB, usedMiB, freeMiB, reservedMiB, temperatureC, utilization] = values.map(natural);
  if (totalMiB !== 24576 || Math.abs(totalMiB - usedMiB - freeMiB - reservedMiB) > 3 || utilization > 100 || temperatureC < 1 || temperatureC > 125) throw new Error("CUDA counters inconsistent");
  return { totalMiB, usedMiB, freeMiB, reservedMiB, temperatureC, utilization };
}
var read = (file) => readFileSync2(file, "utf8").trim();
function hostMemory() {
  const mem = read("/proc/meminfo");
  const availableKiB = natural(/^MemAvailable:\s+(\d+) kB$/m.exec(mem)?.[1]);
  const swapFreeKiB = natural(/^SwapFree:\s+(\d+) kB$/m.exec(mem)?.[1]);
  const psiFull10 = Number(/^full avg10=(\d+(?:\.\d+)?) /m.exec(read("/proc/pressure/memory"))?.[1]);
  if (!Number.isFinite(psiFull10) || psiFull10 > 100) throw new Error("Memory pressure unavailable");
  const zones = read("/proc/zoneinfo").split(/^Node /m).filter((s) => /^\d+, zone\s+Normal$/m.test(s));
  if (!zones.length) throw new Error("Missing Normal zone");
  const normalReserveKiB = Math.max(0, Math.min(...zones.map((z) => natural(/^\s*pages free\s+(\d+)$/m.exec(z)?.[1]) - natural(/^\s*min\s+(\d+)$/m.exec(z)?.[1]) - natural(/^\s*nr_free_cma\s+(\d+)$/m.exec(z)?.[1]))) * 4);
  return { availableKiB, swapFreeKiB, psiFull10, normalReserveKiB };
}
function owner(pid, target) {
  const uid = process.getuid();
  const group2 = "0::/user.slice/user-" + uid + ".slice/user@" + uid + ".service/app.slice/aireward-node-agent.service";
  const processId = identity(pid);
  if (!processId || read("/proc/" + pid + "/cgroup") !== group2) return;
  const exe = basename(readlinkSync2("/proc/" + pid + "/exe"));
  if (target.kind === "llama" ? exe !== "llama-server" : !["maya", "maya-ds4"].includes(exe)) return;
  const status = read("/proc/" + pid + "/status");
  let ancestor = pid;
  for (let depth = 0; depth < 5; depth++) {
    const candidate = identity(ancestor);
    if (!candidate || read("/proc/" + ancestor + "/cgroup") !== group2) return;
    if (listenerOwned(target.port, candidate) && sameProcess(processId, identity(pid)))
      return natural(/^RssAnon:\s+(\d+) kB$/m.exec(status)?.[1]);
    if (target.kind === "llama") return;
    ancestor = natural(/^PPid:\s+(\d+)$/m.exec(read("/proc/" + ancestor + "/status"))?.[1]);
  }
}
function verifyAgent(ports) {
  const uid = process.getuid();
  const group2 = "/sys/fs/cgroup/user.slice/user-" + uid + ".slice/user@" + uid + ".service/app.slice/aireward-node-agent.service/";
  const members = read(group2 + "cgroup.procs").split("\n").map(natural);
  if (!/^frozen 0$/m.test(read(group2 + "cgroup.events")) || members.length > 64 || !ports.every((port) => members.some((pid) => {
    const processId = identity(pid);
    return processId && listenerOwned(port, processId);
  })))
    throw new Error("CUDA controller unavailable");
}
async function readCudaHardware(targets2, signal, controlPort) {
  if (hostname2() !== "aireward-llm" || process.arch !== "x64") throw new Error("Unexpected CUDA host");
  const [device, apps] = await Promise.all([
    nvidia2("--query-gpu=name,memory.total,memory.used,memory.free,memory.reserved,temperature.gpu,utilization.gpu", signal),
    nvidia2("--query-compute-apps=pid,used_gpu_memory", signal)
  ]);
  const memory = gpuMemory(device), host = hostMemory();
  const listeners = targets2.filter((t) => !closedListener(t.port));
  verifyAgent([controlPort, ...listeners.map((t) => t.port)]);
  const target = listeners.length === 1 ? listeners[0] : void 0;
  const pids = /* @__PURE__ */ new Set();
  let managedMiB = 0, recoverableKiB = 0, foreign = listeners.length > 1;
  for (const line of apps ? apps.split("\n") : []) {
    const fields = line.split(",").map((s) => natural(s.trim()));
    const [pid, mib] = fields;
    if (fields.length !== 2 || !pid || pids.has(pid)) throw new Error("Unexpected CUDA process");
    pids.add(pid);
    const rss = target && owner(pid, target);
    if (rss === void 0) foreign = true;
    else {
      managedMiB += mib;
      recoverableKiB += rss;
    }
  }
  if (Math.abs(memory.usedMiB - managedMiB) > 128) foreign = true;
  return { node: "aireward-llm", ...memory, ...host, managedMiB, recoverableKiB, foreign, resident: target?.expected ?? null };
}

// src/adapters/engine-model-status.ts
function engineModelStatus(row) {
  const model = record(row);
  if (typeof model.id !== "string" || !model.id.trim()) return "unknown";
  if (!Object.hasOwn(model, "status")) return "ready";
  const state = typeof model.status === "string" ? model.status : record(model.status).value;
  if (typeof state !== "string") return "unknown";
  switch (state.trim().toLowerCase()) {
    case "loaded":
    case "ready":
    case "running":
      return "ready";
    case "available":
    case "unloaded":
    case "loading":
    case "unloading":
    case "testing":
    case "stopped":
    case "standby":
      return "standby";
    default:
      return "unknown";
  }
}

// src/adapters/lifecycle.ts
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";

// src/node-secret.ts
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from "node:fs";
import { isAbsolute } from "node:path";
function nodeSecret(file) {
  try {
    if (typeof file !== "string" || !isAbsolute(file) || !process.getuid || realpathSync.native(file) !== file)
      throw new Error();
    const before = lstatSync(file);
    if (!before.isFile()) throw new Error();
    const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = fstatSync(fd);
      if (!info.isFile() || info.dev !== before.dev || info.ino !== before.ino || info.nlink !== 1 || info.uid !== process.getuid() || (info.mode & 63) !== 0 || info.size < 1 || info.size > 4096)
        throw new Error();
      const bytes = Buffer.alloc(info.size + 1);
      const count = readSync(fd, bytes, 0, bytes.length, 0);
      if (count !== info.size || fstatSync(fd).ctimeMs !== info.ctimeMs) throw new Error();
      const secret = bytes.toString("utf8", 0, count).split(/\r?\n/).map((line) => line.trim()).find((line) => line && !line.startsWith("#"));
      if (!secret || !/^[\x21-\x7e]{24,2048}$/.test(secret)) throw new Error();
      return secret;
    } finally {
      closeSync(fd);
    }
  } catch {
    throw new Error("Credenziale privata del motore non disponibile.");
  }
}

// src/adapters/lifecycle.ts
var localReadiness = /* @__PURE__ */ Symbol("node-engine-readiness");
function nodeEngineSpec(spec) {
  return { ...spec, [localReadiness]: true };
}
function lifecycleWindow(request, milliseconds, control) {
  const deadline = AbortSignal.timeout(milliseconds);
  const execution = control?.shutdown ? AbortSignal.any([deadline, control.shutdown]) : deadline;
  const preflight = AbortSignal.any([request, execution]);
  return {
    preflight,
    dispatch(generation2) {
      preflight.throwIfAborted();
      control?.onDispatch(generation2);
      return control ? execution : preflight;
    }
  };
}
function url(value2) {
  let parsed;
  try {
    parsed = new URL(value2);
  } catch {
    throw new AdapterError("Invalid engine endpoint.");
  }
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password || parsed.hash || parsed.search) throw new AdapterError("Engine endpoint must be HTTP(S) without embedded credentials or query parameters.");
  return parsed;
}
function expected(spec) {
  const ids = typeof spec.expectedModel === "string" ? [spec.expectedModel] : spec.expectedModel;
  if (!Array.isArray(ids) || !ids.length || ids.length > 32 || ids.some((id) => typeof id !== "string" || !id.trim() || id.length > 1e3)) throw new AdapterError("Readiness requires explicit expected engine model identifiers.");
  return ids;
}
function timeout(spec) {
  const n = spec.timeoutMs ?? 5 * 6e4;
  if (!Number.isSafeInteger(n) || n < 100 || n > 60 * 6e4) throw new AdapterError("Invalid engine readiness timeout.");
  return n;
}
function auth(secret) {
  return secret ? { authorization: `Bearer ${secret}` } : {};
}
function configuredSecret(secret, environment) {
  if (!environment) return secret;
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(environment) || !process.env[environment]) throw new AdapterError("Configured lifecycle credential is unavailable.");
  return process.env[environment];
}
function engineObservationHeaders(spec) {
  if (spec.modelsSecretFile !== void 0) {
    const target = url(spec.modelsUrl);
    if (!spec[localReadiness] || target.protocol !== "http:" || target.hostname !== "127.0.0.1" || !target.port || spec.modelsSecret !== void 0 || spec.modelsSecretEnv !== void 0)
      throw new AdapterError("Engine file credentials require a local node readiness endpoint.");
    return auth(nodeSecret(spec.modelsSecretFile));
  }
  return auth(configuredSecret(spec.modelsSecret, spec.modelsSecretEnv));
}
function switchCredential(spec) {
  return spec.switchSecretEnv || spec.switchSecret ? configuredSecret(spec.switchSecret, spec.switchSecretEnv) : lifecycleSecret(spec.lifecycleSecretEnv);
}
var LifecycleNotAdmitted = class extends AdapterError {
  code;
  constructor(message, status, code) {
    super(message, status);
    this.code = code;
  }
};
async function checkRefusal(response, signal, operationId) {
  if (!operationId || ![409, 423, 503].includes(response.status)) {
    await response.body?.cancel();
    return;
  }
  const result = record(await readJSON(response, signal, 65536));
  const error = record(result.error), code = String(error.code);
  if (result.admitted === false && result.operationId === operationId && ["RESIDENCY_CHANGED", "NODE_BUSY", "NODE_COLD_RESERVE", "NODE_FENCED", "NODE_QUARANTINED"].includes(code))
    throw new LifecycleNotAdmitted(typeof error.message === "string" ? error.message : "Il nodo ha rifiutato la commutazione prima dell\u2019avvio.", response.status, code);
}
async function nodeHeaders(target, secret, signal, operationId = randomUUID()) {
  const response = await pinnedFetch(new URL("/health", target), { headers: auth(secret), signal });
  if (!response.ok) {
    await response.body?.cancel();
    throw new AdapterError("The node control protocol could not be verified.", response.status);
  }
  const state = record(await readJSON(response, signal, 65536));
  if (state.protocol !== "yed1z-node/1" || state.durable !== true || !Number.isSafeInteger(state.generation) || Number(state.generation) < 1) throw new AdapterError("The configured node does not confirm durable admission and fencing.");
  return { "x-yed1z-node-generation": String(state.generation), "x-yed1z-job-id": operationId };
}
async function readEngineStatus(spec, signal) {
  const target = url(spec.modelsUrl), ids = expected(spec);
  const attempt = AbortSignal.any([signal, AbortSignal.timeout(5e3)]);
  try {
    const response = await pinnedFetch(target, { headers: engineObservationHeaders(spec), signal: attempt });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 401 || response.status === 403) throw new AdapterError(`Engine readiness requires valid authorization (HTTP ${response.status}).`, response.status);
      return "unreachable";
    }
    const payload = record(await readJSON(response, attempt, 1024 * 1024));
    if (!Array.isArray(payload.data)) return "unknown";
    const models = payload.data.map((item) => ({ id: record(item).id, state: engineModelStatus(item) }));
    const matching = models.filter((model) => typeof model.id === "string" && ids.includes(model.id));
    const ready = new Set(matching.filter((model) => model.state === "ready").map((model) => model.id));
    if (matching.some((model) => model.state !== "ready" && ready.has(model.id))) return "unknown";
    if (ready.size) return "ready";
    if (models.some((model) => model.state === "unknown")) return "unknown";
    return "standby";
  } catch (error) {
    signal.throwIfAborted();
    if (attempt.aborted) return "unreachable";
    const code = record(error).code;
    if (typeof code === "string" && ["ECONNREFUSED", "ECONNRESET", "EHOSTUNREACH", "ENETUNREACH", "ETIMEDOUT"].includes(code)) return "unreachable";
    throw error;
  }
}
async function isEngineReady(spec, signal) {
  const state = await readEngineStatus(spec, signal);
  if (state === "unknown") throw new AdapterError("Engine catalog reports an indeterminate model status. Activation was not authorized.");
  return state === "ready";
}
async function waitEngineReady(spec, signal, onStatus = () => {
}) {
  url(spec.modelsUrl);
  expected(spec);
  const scoped = AbortSignal.any([signal, AbortSignal.timeout(timeout(spec))]);
  const pollMs = spec.pollMs ?? 1e3;
  if (!Number.isSafeInteger(pollMs) || pollMs < 20 || pollMs > 3e4) throw new AdapterError("Invalid readiness polling interval.");
  try {
    onStatus("loading");
    while (!await isEngineReady(spec, scoped)) await delay(pollMs, void 0, { signal: scoped });
    onStatus("ready");
  } catch (error) {
    signal.throwIfAborted();
    if (scoped.aborted) throw new AdapterError("The expected engine model did not become ready before the deadline.");
    throw error;
  }
}
async function ensureHttpEngine(spec, signal, onStatus = () => {
}, control) {
  url(spec.modelsUrl);
  expected(spec);
  const switchUrl = spec.switchUrl ? url(spec.switchUrl) : void 0;
  const serialized = JSON.stringify(spec.body ?? {});
  if (Buffer.byteLength(serialized) > 32 * 1024) throw new AdapterError("Engine activation payload exceeds the limit.");
  const window = lifecycleWindow(signal, timeout(spec), control);
  let scoped = window.preflight;
  try {
    onStatus("checking");
    if (await isEngineReady(spec, scoped)) {
      onStatus("ready");
      return;
    }
    if (switchUrl) {
      onStatus("switching");
      const secret = switchCredential(spec);
      const headers = spec.residency ? {
        "x-yed1z-node-generation": String(spec.residency.generation),
        "x-yed1z-job-id": spec.operationId ?? randomUUID(),
        "x-yed1z-residency-revision": String(spec.residency.revision),
        "x-yed1z-residency-groups": spec.residency.groups.join(",")
      } : spec.nodeProtocol ? await nodeHeaders(switchUrl, secret, scoped, spec.operationId) : {};
      if (control?.beforeDispatch) await control.beforeDispatch();
      scoped = window.dispatch(spec.nodeProtocol ? Number(headers["x-yed1z-node-generation"]) : void 0);
      const response = await pinnedFetch(switchUrl, { method: "POST", body: serialized, headers: { ...auth(secret), ...headers, "content-type": "application/json" }, signal: scoped });
      if (!response.ok) {
        await checkRefusal(response, scoped, headers["x-yed1z-job-id"]);
        throw new AdapterError(`Engine activation returned HTTP ${response.status}.`, response.status);
      }
      if (response.status !== 204) {
        const result = record(await readJSON(response, scoped, 1024 * 1024));
        if (result.ok === false || result.error) throw new AdapterError("The node agent rejected engine activation.");
        if (spec.nodeProtocol) {
          const receipt = record(result.job);
          if (result.terminationConfirmed !== true || receipt.status !== "completed" || receipt.id !== headers["x-yed1z-job-id"]) throw new AdapterError("The node did not confirm the expected activation receipt.");
        }
      } else if (spec.nodeProtocol) throw new AdapterError("The node returned no durable activation receipt.");
    }
    await waitEngineReady(spec, scoped, onStatus);
  } catch (error) {
    if (scoped === window.preflight) signal.throwIfAborted();
    control?.shutdown?.throwIfAborted();
    if (scoped.aborted) throw new AdapterError("Engine activation exceeded its deadline.");
    throw error;
  }
}
function lifecycleSecret(name) {
  if (!name) return;
  const value2 = process.env[name];
  if (!value2 || value2.length < 24) throw new AdapterError("Credenziale lifecycle configurata assente o troppo corta.");
  return value2;
}
async function stopStrataEngine(spec, signal, legacySecret, control) {
  const stop = url(spec.url), health = url(spec.healthUrl);
  const window = lifecycleWindow(signal, 3e4, control);
  const secret = configuredSecret(spec.secret ?? legacySecret, spec.secretEnv), healthSecret = configuredSecret(spec.healthSecret, spec.healthSecretEnv);
  const headers = spec.nodeProtocol ? await nodeHeaders(stop, secret, window.preflight, spec.operationId) : {};
  const scope = window.dispatch();
  const response = await pinnedFetch(stop, { method: "POST", headers: { "content-type": "application/json", ...auth(secret), ...headers }, body: "{}", signal: scope });
  if (!response.ok) {
    await checkRefusal(response, scope, headers["x-yed1z-job-id"]);
    throw new AdapterError("Il nodo non ha accettato l\u2019arresto del motore.", response.status);
  }
  const acknowledged = record(await readJSON(response, scope, 65536));
  if (acknowledged.ok !== true) throw new AdapterError("Arresto non confermato.");
  if (spec.nodeProtocol) {
    const receipt = record(acknowledged.job);
    if (acknowledged.terminationConfirmed !== true || receipt.status !== "completed" || receipt.id !== headers["x-yed1z-job-id"]) throw new AdapterError("Il nodo non ha confermato la ricevuta di arresto prevista.");
    return;
  }
  while (true) {
    const checked = await pinnedFetch(health, { signal: scope, headers: auth(healthSecret) });
    if (checked.ok) {
      const data = record(await readJSON(checked, scope, 65536));
      if (data.strata_state === "idle" && (data.active_model === null || data.active_model === "none")) return;
    } else await checked.body?.cancel();
    await delay(350, void 0, { signal: scope });
  }
}

// src/cuda-pressure.ts
var GiB = 1024 ** 2;
var profile = "rtx-3090-v1";
function requireConfig(test) {
  if (!test) throw new Error("Configurazione della protezione RTX 3090 incompleta o incoerente.");
}
var group = "cuda3090-memory";
function grouped(v) {
  return v?.length === 1 && v[0] === group;
}
function local(raw) {
  const url2 = new URL(raw);
  requireConfig(url2.origin === "http://127.0.0.1:" + url2.port && url2.port && !url2.search && !url2.hash && !url2.username && !url2.password);
  return url2;
}
function domain(o) {
  const a = o.admission, n = o.nativeAdmission, actions = o.lifecycleActions;
  requireConfig(o.kind === "openai" && o.adminToken && a?.statePath && isAbsolute2(a.statePath) && a.resources?.length === 1 && a.resources[0].capacity === 1 && a.resources[0].id === group && grouped(o.inferenceResources) && n && grouped(n.resources) && actions && o.engineMounts);
  const control = local(n.control.healthUrl);
  const stop = actions.stop;
  requireConfig(stop?.kind === "stop" && grouped(stop.resources) && stop.spec.healthUrl === control.href && stop.spec.url === control.origin + "/stop" && control.pathname === "/health");
  const targets2 = [];
  for (const [action, mount] of [["glm", "maya"], ["deepseek1214", "deepseek1214"], ["qwen4", "qwen4"]]) {
    const route = actions[action], engine = o.engineMounts[mount];
    requireConfig(route?.kind === "switch" && grouped(route.resources) && engine && grouped(engine.resources));
    const spec = route.spec;
    const url2 = local(engine.upstream);
    const model = n.control.models.find((m) => m.modelsUrl === spec.modelsUrl);
    requireConfig(model && model.expected === spec.expectedModel && model.aliases.includes(action) && spec.body?.model === action && spec.switchUrl === control.origin + "/switch" && !spec.nodeProtocol && url2.pathname === "/v1" && spec.modelsUrl === url2.origin + "/v1/models" && spec.modelsSecretFile === engine.secretFile && model.modelsSecretFile === engine.secretFile && !engine.secretEnv && !spec.modelsSecretEnv && !spec.modelsSecret);
    targets2.push({ port: Number(url2.port), expected: model.expected, spec: nodeEngineSpec(spec), mount, kind: action === "qwen4" ? "llama" : "maya" });
  }
  requireConfig(Object.keys(actions).length === 4 && Object.keys(o.engineMounts).length === 3 && n.control.models.length === 3 && new Set(targets2.map((t) => t.port)).size === 3 && new Set(targets2.map((t) => t.expected)).size === 3 && o.upstream === o.engineMounts.maya.upstream);
  for (const [model, entry] of Object.entries(o.modelUpstreams ?? {})) {
    const t = targets2.find((t2) => t2.expected === model);
    requireConfig(t && grouped(entry.resources) && entry.upstream === o.engineMounts[t.mount].upstream && entry.secretFile === o.engineMounts[t.mount].secretFile && !entry.secretEnv);
  }
  return { targets: targets2, controlPort: Number(control.port) };
}
async function observeTarget(t, signal, loaded) {
  const get = async (path4, limit) => {
    const response = await pinnedFetch(new URL(path4, t.spec.modelsUrl), { signal, headers: engineObservationHeaders(t.spec) });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error();
    }
    return readJSON(response, signal, limit);
  };
  const [catalog, slots, status] = await Promise.all([
    get("/v1/models", 512 * 1024),
    get("/slots", 256 * 1024),
    t.kind === "maya" ? get("/v1/status", 128 * 1024) : void 0
  ]);
  const models = record(catalog).data;
  if (!Array.isArray(models) || !Array.isArray(slots) || slots.length > 64 || models.filter((row) => record(row).id === t.expected).length !== 1 || !models.some((row) => record(row).id === t.expected && engineModelStatus(row) === (loaded ? "ready" : "standby")) || loaded !== Boolean(slots.length) || !loaded && t.kind !== "maya") return "PRESSURE_CUDA_ENGINE";
  if (slots.some((slot) => record(slot).is_processing !== false)) return "PRESSURE_CUDA_QUEUE";
  if (t.kind === "maya") {
    const data = record(status), activity = record(data.activity);
    if (data.service !== "maya" || data.model !== t.expected) return "PRESSURE_CUDA_ENGINE";
    if (activity.in_flight !== 0 || record(activity.queue).waiting !== 0) return "PRESSURE_CUDA_QUEUE";
  }
}
function cudaPressure(h) {
  if (h.foreign) return "PRESSURE_CUDA_FOREIGN";
  if (h.temperatureC >= 84) return "PRESSURE_CUDA_THERMAL";
  if (h.availableKiB < 8 * GiB || h.normalReserveKiB < 256 * 1024) return "PRESSURE_RAM";
  if (h.psiFull10 >= 5 || h.psiFull10 >= 0.5 && h.availableKiB < 20 * GiB) return "PRESSURE_PSI";
  if (h.swapFreeKiB < 3 * GiB && h.availableKiB < 20 * GiB) return "PRESSURE_SWAP";
  if (h.freeMiB < (h.resident ? 96 : 24e3)) return "PRESSURE_CUDA_VRAM";
  if (h.utilization >= 80) return "PRESSURE_CUDA_QUEUE";
}
function cudaSwitchPressure(h, kind) {
  if (h.freeMiB + h.managedMiB < 24e3) return "PRESSURE_CUDA_VRAM";
  if (h.swapFreeKiB < 4 * GiB) return "PRESSURE_SWAP";
  if (h.psiFull10 >= 1) return "PRESSURE_PSI";
  if (h.availableKiB + h.recoverableKiB < (kind === "llama" ? 32 : 115) * GiB) return "PRESSURE_RAM";
}
var CudaPressureGuard = class {
  fleet;
  read;
  pending;
  cached;
  constructor(options, read3 = readCudaHardware) {
    this.fleet = domain(options);
    this.read = read3;
  }
  model(url2, model) {
    return this.fleet.targets.find((t) => t.expected === model && t.port === Number(url2.port));
  }
  async sample(start) {
    const signal = AbortSignal.timeout(800);
    const missing = { profile, ok: false, reason: "PRESSURE_CUDA_SAMPLE", nodes: [] };
    try {
      const h = await this.read(this.fleet.targets, signal, this.fleet.controlPort);
      const target = this.fleet.targets.find((t) => t.expected === h.resident);
      let reason;
      if (h.foreign) reason = "PRESSURE_CUDA_FOREIGN";
      else if (target) {
        try {
          reason = await observeTarget(target, signal, h.managedMiB > 0);
        } catch {
          reason = "PRESSURE_CUDA_ENGINE";
        }
        if (!h.managedMiB && !reason) h.resident = null;
      } else if (h.managedMiB || h.resident) reason = "PRESSURE_CUDA_ENGINE";
      if (signal.aborted || performance.now() - start >= 800) return missing;
      reason ??= cudaPressure(h);
      const blockedSwitches = reason ? [] : this.fleet.targets.flatMap((t) => {
        const block = t.expected === h.resident ? void 0 : cudaSwitchPressure(h, t.kind);
        return block ? [{ model: t.expected, reason: block }] : [];
      });
      return { profile, ok: !reason, reason: reason ?? "OK", nodes: [h], blockedSwitches };
    } catch {
      return missing;
    }
  }
  async check(fresh = false) {
    if (!fresh && !this.pending && this.cached && performance.now() < this.cached.until) return this.cached.state;
    if (fresh && this.pending) {
      await this.pending;
    }
    const now = performance.now();
    this.pending ??= this.sample(now).then((state) => {
      this.cached = { state, until: now + 1e3 };
      return state;
    }).finally(() => {
      this.pending = void 0;
    });
    return this.pending;
  }
  switchPressure(h, action) {
    const target = this.fleet.targets.find((t) => t.spec.body?.model === action);
    try {
      if (target) engineObservationHeaders(target.spec);
    } catch {
      return "PRESSURE_CUDA_ENGINE";
    }
    return cudaSwitchPressure(h, target?.kind);
  }
};

// src/cuda-supervisor.ts
import { createHash as createHash2 } from "node:crypto";

// src/node-admission.ts
import { DatabaseSync } from "node:sqlite";
import { randomUUID as randomUUID2 } from "node:crypto";
import { chmodSync, existsSync, lstatSync as lstatSync2, mkdirSync, realpathSync as realpathSync2 } from "node:fs";
import path from "node:path";
var NodeAdmissionError = class extends Error {
  status;
  code;
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
};
var validId = (value2) => /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value2);
var active = (job) => job.status === "running" || job.status === "uncertain";
var NodeAdmission = class {
  generation;
  holder = randomUUID2();
  resources;
  durable;
  db;
  closed = false;
  constructor(statePath = ":memory:", resources = [{ id: "engine", capacity: 1 }]) {
    if (!resources.length || resources.length > 32 || new Set(resources.map((r) => r.id)).size !== resources.length || resources.some((r) => !validId(r.id) || !Number.isSafeInteger(r.capacity) || r.capacity < 1 || r.capacity > 64))
      throw new NodeAdmissionError(400, "NODE_CONFIG", "Risorse del nodo non valide.");
    this.resources = resources.map((r) => ({ ...r }));
    this.durable = statePath !== ":memory:";
    if (this.durable) {
      if (!path.isAbsolute(statePath)) throw new NodeAdmissionError(400, "NODE_CONFIG", "Il journal del nodo richiede un percorso assoluto.");
      const parent = path.dirname(statePath);
      mkdirSync(parent, { recursive: true, mode: 448 });
      if (realpathSync2(parent) !== path.resolve(parent) || existsSync(statePath) && (!lstatSync2(statePath).isFile() || lstatSync2(statePath).isSymbolicLink())) throw new NodeAdmissionError(400, "NODE_CONFIG", "Il journal deve essere un file regolare, senza alias simbolici.");
      const parentInfo = lstatSync2(parent);
      if (process.platform !== "win32" && ((parentInfo.mode & 18) !== 0 || process.getuid && parentInfo.uid !== process.getuid())) throw new NodeAdmissionError(400, "NODE_CONFIG", "La directory del journal deve appartenere al servizio e non essere scrivibile da altri utenti.");
    }
    this.db = new DatabaseSync(statePath);
    if (this.durable) chmodSync(statePath, 384);
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS node_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS node_jobs (id TEXT PRIMARY KEY, status TEXT NOT NULL, data TEXT NOT NULL); CREATE INDEX IF NOT EXISTS node_jobs_status ON node_jobs(status);");
    try {
      this.generation = this.transaction(() => {
        const schema = this.db.prepare("SELECT value FROM node_meta WHERE key='schema_version'").get();
        if (schema && schema.value !== "1") throw new NodeAdmissionError(409, "NODE_SCHEMA", "Versione del journal del nodo non supportata; non usare un runtime precedente sullo stato nuovo.");
        this.db.prepare("INSERT OR IGNORE INTO node_meta(key,value) VALUES('schema_version','1')").run();
        const resources2 = JSON.stringify(this.resources.slice().sort((a, b) => a.id.localeCompare(b.id)));
        const previousResources = this.db.prepare("SELECT value FROM node_meta WHERE key='resources'").get();
        const outstanding = this.db.prepare("SELECT COUNT(*) AS count FROM node_jobs WHERE status IN ('running','uncertain')").get();
        if (previousResources && previousResources.value !== resources2 && Number(outstanding.count) > 0) throw new NodeAdmissionError(409, "NODE_RESOURCE_CONFIG_BUSY", "Riconcilia i lavori pendenti prima di rinominare risorse o modificarne la capacit\xE0.");
        this.db.prepare("INSERT OR REPLACE INTO node_meta(key,value) VALUES('resources',?)").run(resources2);
        const previous = this.db.prepare("SELECT value FROM node_meta WHERE key='generation'").get();
        const generation2 = Number(previous?.value ?? "0") + 1;
        this.db.prepare("INSERT OR REPLACE INTO node_meta(key,value) VALUES('generation',?)").run(String(generation2));
        for (const job of this.jobs("running")) this.put({ ...job, status: "uncertain", updatedAt: (/* @__PURE__ */ new Date()).toISOString(), reason: "Il controller del nodo \xE8 ripartito; l\u2019esito del lavoro precedente deve essere riconciliato." });
        return generation2;
      });
    } catch (error) {
      this.db.close();
      throw error;
    }
  }
  transaction(fn) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const value2 = fn();
      this.db.exec("COMMIT");
      return value2;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  put(job) {
    this.db.prepare("INSERT OR REPLACE INTO node_jobs(id,status,data) VALUES(?,?,?)").run(job.id, job.status, JSON.stringify(job));
  }
  current() {
    if (this.closed) throw new NodeAdmissionError(503, "NODE_CLOSED", "Il controller del nodo \xE8 fermo.");
    const row = this.db.prepare("SELECT value FROM node_meta WHERE key='generation'").get();
    if (Number(row.value) !== this.generation) throw new NodeAdmissionError(409, "NODE_FENCED", "Un nuovo controller ha preso in carico il nodo.");
  }
  jobs(status) {
    const rows = status ? this.db.prepare("SELECT data FROM node_jobs WHERE status=? ORDER BY rowid DESC LIMIT 10000").all(status) : this.db.prepare("SELECT data FROM node_jobs ORDER BY rowid DESC LIMIT 10000").all();
    return rows.map((row) => JSON.parse(String(row.data)));
  }
  get(id) {
    const row = this.db.prepare("SELECT data FROM node_jobs WHERE id=?").get(id);
    return row ? JSON.parse(String(row.data)) : void 0;
  }
  begin(input) {
    return this.transaction(() => {
      this.current();
      if (input.expectedGeneration !== void 0 && input.expectedGeneration !== this.generation) throw new NodeAdmissionError(409, "NODE_FENCED", "La generazione del nodo \xE8 cambiata: rileggere stato e ricevuta.");
      const id = input.id ?? randomUUID2();
      if (input.lifecycleAction !== void 0 && (input.kind !== "lifecycle" || !validId(input.lifecycleAction))) throw new NodeAdmissionError(400, "NODE_JOB", "Ricetta non valida.");
      if (!validId(id) || !/^[a-f0-9]{64}$/.test(input.requestDigest) || !["inference", "embedding", "lifecycle"].includes(input.kind)) throw new NodeAdmissionError(400, "NODE_JOB", "Identit\xE0 o digest del lavoro non valido.");
      const resources = [...new Set(input.resources ?? this.resources.map((r) => r.id))].sort();
      if (!resources.length || resources.some((id2) => !this.resources.some((r) => r.id === id2))) throw new NodeAdmissionError(400, "NODE_RESOURCE", "La richiesta usa risorse non registrate.");
      const previous = this.get(id);
      if (previous) {
        if (previous.requestDigest !== input.requestDigest || previous.kind !== input.kind || JSON.stringify(previous.resources) !== JSON.stringify(resources)) throw new NodeAdmissionError(409, "NODE_ID_CONFLICT", "Identit\xE0 del lavoro gi\xE0 utilizzata per una richiesta differente.");
        return { job: previous, duplicate: true };
      }
      const outstanding = this.db.prepare("SELECT data FROM node_jobs WHERE status IN ('running','uncertain')").all().map((row) => JSON.parse(String(row.data)));
      for (const resource of resources) {
        const overlapping = outstanding.filter((job2) => job2.resources.includes(resource));
        if (overlapping.some((job2) => job2.status === "uncertain")) throw new NodeAdmissionError(423, "NODE_QUARANTINED", "Risorsa in quarantena: l\u2019esito di una richiesta precedente non \xE8 confermato.");
        const capacity = this.resources.find((r) => r.id === resource).capacity;
        if (overlapping.length && (input.kind === "lifecycle" || overlapping.some((job2) => job2.kind === "lifecycle")) || overlapping.length >= capacity)
          throw new NodeAdmissionError(503, "NODE_BUSY", "Risorse del nodo occupate. La richiesta pu\xF2 attendere nella coda del coordinator.");
      }
      const revision = this.admissionRevision();
      if (input.residency && (input.kind !== "lifecycle" || input.residency.revision !== revision || JSON.stringify(input.residency.groups) !== JSON.stringify(resources)))
        throw new NodeAdmissionError(409, "RESIDENCY_CHANGED", "Risorse o ammissioni cambiate dopo la verifica di residenza.");
      this.db.prepare("INSERT OR REPLACE INTO node_meta(key,value) VALUES('admission_revision',?)").run(String(revision + 1));
      const timestamp = (/* @__PURE__ */ new Date()).toISOString();
      const job = { id, ...input.source ? { source: input.source } : {}, generation: this.generation, holder: this.holder, kind: input.kind, ...input.lifecycleAction ? { lifecycleAction: input.lifecycleAction } : {}, resources, requestDigest: input.requestDigest, status: "running", createdAt: timestamp, updatedAt: timestamp };
      this.put(job);
      return { job, duplicate: false };
    });
  }
  assertRunning(expected2) {
    this.current();
    const job = this.get(expected2.id);
    if (!job || job.status !== "running" || job.holder !== this.holder || job.generation !== this.generation || job.requestDigest !== expected2.requestDigest)
      throw new NodeAdmissionError(409, "NODE_FENCED", "Prenotazione del nodo non pi\xF9 valida.");
    return job;
  }
  pressureCooldownUntil() {
    this.current();
    return Number(this.db.prepare("SELECT value FROM node_meta WHERE key='pressure_cooldown_until'").get()?.value ?? 0);
  }
  coldStartDeferred() {
    this.current();
    const until = Number(this.db.prepare("SELECT value FROM node_meta WHERE key='strix_cold_until'").get()?.value ?? 0);
    return !Number.isSafeInteger(until) || until > Date.now();
  }
  startPressureCooldown() {
    this.db.prepare("INSERT OR REPLACE INTO node_meta(key,value) VALUES('pressure_cooldown_until',?)").run(String(Date.now() + 6e5));
  }
  /** Commit only the live, exclusive startup lease. No previously uncertain
   * receipt can be rewritten or released through this path. */
  failStoppedStartup(expected2, revision) {
    return this.failColdStart(expected2, revision, "NODE_START_FAILED_STOPPED");
  }
  deferColdStart(expected2, revision) {
    return this.failColdStart(expected2, revision, "NODE_COLD_RESERVE");
  }
  failColdStart(expected2, revision, reason) {
    return this.transaction(() => {
      const job = this.assertRunning(expected2);
      const state = this.snapshot();
      if (!state.durable || !Number.isSafeInteger(revision) || revision !== state.admissionRevision || state.activeRequests !== 1 || state.uncertainRequests || state.queuedRequests || job.kind !== "lifecycle" || job.lifecycleAction !== "strix-nixlab1214" || job.resources.length !== 2 || job.resources[0] !== "strix01-memory" || job.resources[1] !== "strix02-memory")
        throw new NodeAdmissionError(409, "NODE_FENCED", "Prenotazione esclusiva Dual Strix non confermata.");
      const receipt = {
        ...job,
        status: "failed",
        reason,
        httpStatus: 503,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      if (reason === "NODE_START_FAILED_STOPPED") this.startPressureCooldown();
      else this.db.prepare("INSERT OR REPLACE INTO node_meta(key,value) VALUES('strix_cold_until',?)").run(String(Date.now() + 12e4));
      this.put(receipt);
      return receipt;
    });
  }
  settle(id, status, details = {}) {
    if (this.closed) return;
    this.transaction(() => {
      this.current();
      const job = this.get(id);
      if (!job || job.generation !== this.generation || job.holder !== this.holder || job.status !== "running") return;
      if (job.lifecycleAction === "pressure-release" && status === "completed") this.startPressureCooldown();
      this.put({ ...job, ...details, status, updatedAt: (/* @__PURE__ */ new Date()).toISOString() });
    });
  }
  reconcile(id, input) {
    return this.transaction(() => {
      this.current();
      if (input.expectedGeneration !== this.generation) throw new NodeAdmissionError(409, "NODE_FENCED", "La generazione del nodo \xE8 cambiata.");
      const job = this.get(id);
      if (!job) throw new NodeAdmissionError(404, "NODE_JOB", "Lavoro non trovato.");
      if (job.status !== "uncertain") throw new NodeAdmissionError(409, "NODE_STATE", "Soltanto un lavoro incerto pu\xF2 essere riconciliato.");
      if (input.executorStopped !== true || !["completed", "failed", "cancelled"].includes(input.outcome) || typeof input.evidence !== "string" || input.evidence.trim().length < 8 || input.evidence.length > 4e3 || typeof input.actor !== "string" || !input.actor.trim() || input.actor.length > 120)
        throw new NodeAdmissionError(400, "NODE_RECONCILIATION", "Servono esito, prova della terminazione e operatore responsabile.");
      const at = (/* @__PURE__ */ new Date()).toISOString();
      const result = { ...job, status: input.outcome, updatedAt: at, reconciliation: { actor: input.actor, evidence: input.evidence.trim(), executorStopped: true, at } };
      this.put(result);
      return result;
    });
  }
  admissionRevision() {
    return Number(this.db.prepare("SELECT value FROM node_meta WHERE key='admission_revision'").get()?.value ?? 0);
  }
  snapshot() {
    this.current();
    const rows = this.db.prepare("SELECT data FROM node_jobs WHERE status IN ('running','uncertain')").all().map((row) => JSON.parse(String(row.data)));
    return {
      protocol: "yed1z-node/1",
      admissionRevision: this.admissionRevision(),
      generation: this.generation,
      durable: this.durable,
      activeRequests: rows.filter((r) => r.status === "running").length,
      uncertainRequests: rows.filter((r) => r.status === "uncertain").length,
      queuedRequests: 0,
      capacity: rows.some((r) => r.status === "uncertain" || r.kind === "lifecycle") ? 0 : Math.min(...this.resources.map((r) => r.capacity)),
      resources: this.resources.map((r) => ({ ...r, active: rows.filter((job) => job.resources.includes(r.id) && active(job)).length, quarantined: rows.some((job) => job.resources.includes(r.id) && job.status === "uncertain") }))
    };
  }
  close() {
    if (this.closed) return;
    try {
      for (const job of this.jobs("running")) if (job.generation === this.generation && job.holder === this.holder) this.settle(job.id, "uncertain", { reason: "Controller fermato prima della conferma di completamento." });
    } catch {
    }
    this.closed = true;
    this.db.close();
  }
};

// src/cuda-supervisor.ts
var protectiveStop = /* @__PURE__ */ new Set(["PRESSURE_RAM", "PRESSURE_PSI", "PRESSURE_SWAP", "PRESSURE_CUDA_THERMAL"]);
function idleForStop(state) {
  return state.nodes.length === 1 && state.nodes[0].utilization < 80 && (state.ok || protectiveStop.has(state.reason) || state.reason === "PRESSURE_CUDA_VRAM");
}
var CudaSupervisor = class {
  abort = new AbortController();
  admission;
  guard;
  previous = "";
  timer;
  warning;
  constructor(admission, guard) {
    this.admission = admission;
    this.guard = guard;
  }
  async sample(fresh) {
    const s = await this.guard.check(fresh);
    const until = this.admission.pressureCooldownUntil();
    const state = !Number.isSafeInteger(until) || until > Date.now() ? { ...s, ok: false, reason: "PRESSURE_RECOVERY", cooldownUntil: until } : s;
    if (state.reason !== this.previous) {
      this.previous = state.reason;
      process.stderr.write(JSON.stringify({ event: "node.pressure", profile: s.profile, reason: state.reason }) + "\n");
    }
    return state;
  }
  observe() {
    return this.sample(false);
  }
  async authorize(job, action, signal, target) {
    const state = await this.sample(true);
    signal.throwIfAborted();
    this.admission.assertRunning(job);
    const h = state.nodes[0];
    let reason = state.ok ? void 0 : state.reason;
    if (action === "stop" && idleForStop(state)) return;
    if (!reason && action === "inference" && (!target || h.resident !== target)) reason = "PRESSURE_CUDA_ENGINE";
    if (!reason && action === "switch" && (!target || h.resident !== target))
      reason = this.guard.switchPressure(h, job.lifecycleAction);
    if (reason) throw new NodeAdmissionError(503, "NODE_BUSY", "RTX 3090 temporaneamente indisponibile (" + reason + ").");
  }
  start(native, stop) {
    const schedule = (ms) => {
      if (!this.abort.signal.aborted) this.timer = setTimeout(() => {
        void this.tick(native, stop).then((resident2) => schedule(resident2 ? 5e3 : 3e4), () => {
          this.warning = void 0;
          schedule(1e4);
        });
      }, ms).unref();
    };
    schedule(5e3);
  }
  close() {
    clearTimeout(this.timer);
    this.abort.abort();
  }
  // Only physical pressure may cause an orderly release. A missing sensor,
  // a foreign PID, a full VRAM allocation or an engine timeout never may.
  async tick(native, stop) {
    const signal = this.abort.signal;
    const state = await this.sample(true);
    const resident2 = state.nodes[0]?.resident;
    const snap = this.admission.snapshot();
    if (!resident2 || signal.aborted || snap.activeRequests || snap.uncertainRequests || !protectiveStop.has(state.reason) || !idleForStop(state)) {
      this.warning = void 0;
      return Boolean(resident2);
    }
    const now = performance.now();
    if (!this.warning || this.warning.resident !== resident2 || now - this.warning.last > 12e3 || this.warning.revision !== snap.admissionRevision)
      this.warning = { resident: resident2, since: now, last: now, revision: snap.admissionRevision };
    this.warning.last = now;
    if (now - this.warning.since < 4500) return true;
    this.warning = void 0;
    const requestDigest = createHash2("sha256").update("cuda-pressure-release:" + resident2).digest("hex");
    const { job } = this.admission.begin({ kind: "lifecycle", lifecycleAction: "pressure-release", requestDigest });
    let dispatched = false;
    try {
      const confirm = await this.sample(true);
      this.admission.assertRunning(job);
      if (signal.aborted || !idleForStop(confirm) || !protectiveStop.has(confirm.reason) || confirm.nodes[0].resident !== resident2) {
        this.admission.settle(job.id, "cancelled");
        return true;
      }
      const token = native.delegate(job, "stop", stop.url);
      if (!token) throw new Error("Unregistered native stop");
      await stopStrataEngine({ ...stop, secret: token, secretEnv: void 0 }, signal, void 0, {
        onDispatch() {
          dispatched = true;
        }
      });
      await native.confirmDelegate(job, signal, true);
      const after = await this.guard.check(true);
      const h = after.nodes[0];
      if (!h || h.resident !== null || h.foreign || h.managedMiB !== 0 || h.usedMiB > 128)
        throw new Error("CUDA release not confirmed");
      this.admission.settle(job.id, "completed", { reason: state.reason });
      process.stderr.write(JSON.stringify({ event: "node.pressure_release", status: "completed", reason: state.reason }) + "\n");
    } catch {
      const status = dispatched ? "uncertain" : "cancelled";
      this.admission.settle(job.id, status, { reason: state.reason });
      process.stderr.write(JSON.stringify({ event: "node.pressure_release", status, reason: state.reason }) + "\n");
    } finally {
      native.revoke(job);
    }
    return true;
  }
};

// src/native-admission.ts
import { createServer } from "node:http";
import { createHash as createHash3, createHmac, randomUUID as randomUUID3, timingSafeEqual } from "node:crypto";
import { setTimeout as delay2 } from "node:timers/promises";
function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { resolve, promise };
}
function localUrl(raw) {
  const url2 = new URL(raw);
  if (url2.protocol !== "http:" || url2.hostname !== "127.0.0.1" || !url2.port || url2.username || url2.password || url2.hash || url2.search)
    throw new Error("Native observations require fixed loopback URLs.");
  return url2;
}
async function read2(url2, signal, modelsSecretFile) {
  const scope = AbortSignal.any([signal, AbortSignal.timeout(2500)]);
  try {
    const headers = modelsSecretFile === void 0 ? void 0 : { authorization: "Bearer " + nodeSecret(modelsSecretFile) };
    const r = await pinnedFetch(url2, { signal: scope, headers });
    if (!r.ok) {
      await r.body?.cancel();
      return;
    }
    return record(await readJSON(r, scope, 1048576));
  } catch {
    return;
  }
}
var contains = (data, expected2) => Array.isArray(data?.data) && data.data.some((raw) => record(raw).id === expected2 && engineModelStatus(raw) === "ready");
function nativeAdmissionServer(admission, config, authorize) {
  const key = process.env[config.tokenEnv], confirmMs = config.confirmMs ?? 3e5;
  if (!key || key.length < 32 || !Number.isSafeInteger(config.port) || config.port < 1 || config.port > 65535 || !config.resources.length || config.resources.some((id) => !admission.resources.some((r) => r.id === id)) || !config.control?.models?.length || !Number.isSafeInteger(confirmMs) || confirmMs < 250 || confirmMs > 3e5)
    throw new Error("Native control requires a private credential and registered physical resources.");
  const models = config.control.models.map((m) => ({ ...m, url: localUrl(m.modelsUrl) })), health = localUrl(config.control.healthUrl);
  const digest2 = (v) => createHash3("sha256").update(v).digest();
  const bearer = digest2("Bearer " + key), workers = /* @__PURE__ */ new Map(), delegates = /* @__PURE__ */ new Map(), shutdown = new AbortController();
  const signature = (value2) => createHmac("sha256", key).update(value2).digest("hex");
  function delegate(job, action, url2) {
    if (!url2 || new URL(url2).origin !== health.origin)
      return;
    const payload = [job.generation, job.id, action].join(".");
    delegates.set(payload, { used: false, done: deferred() });
    return "yed1z-native-v1." + payload + "." + signature(payload);
  }
  async function confirmDelegate(job, signal, dispatched) {
    const d = ["switch", "stop"].map((a) => delegates.get([job.generation, job.id, a].join("."))).find((x) => x?.used);
    if (!d) {
      if (dispatched) throw new Error("Native executor did not claim the dispatched lifecycle operation.");
      return;
    }
    const gate = AbortSignal.any([signal, shutdown.signal, AbortSignal.timeout(confirmMs + 2e3)]);
    gate.throwIfAborted();
    const expired = deferred(), abort = () => expired.resolve(false);
    gate.addEventListener("abort", abort, { once: true });
    try {
      if (!await Promise.race([d.done.promise, expired.promise]))
        throw new Error("Native lifecycle did not attest the executor and its actual effect.");
    } finally {
      gate.removeEventListener("abort", abort);
    }
  }
  function revoke(job) {
    for (const a of ["switch", "stop"])
      delegates.delete([job.generation, job.id, a].join("."));
  }
  async function confirm(worker, proof) {
    const model = models.find((m) => m.aliases.includes(String(proof.target).toLowerCase()));
    const warm = worker.action === "switch" && proof.warm === true && worker.previous?.model === model?.expected && worker.previous?.owner;
    const candidate = warm || identity(proof.launchedPid);
    if (worker.action === "switch" && (!model || !candidate || !warm && worker.before.some((p) => sameProcess(p, candidate))))
      return false;
    const sig = AbortSignal.any([shutdown.signal, AbortSignal.timeout(confirmMs)]);
    while (!sig.aborted) {
      if (worker.action === "stop") {
        const data = await read2(health, sig);
        if (data?.strata_state === "idle" && (data.active_model === null || data.active_model === "none") && worker.before.every((p) => !sameProcess(p, identity(p.pid))) && models.every((m) => closedListener(Number(m.url.port))))
          return true;
      } else if (model && candidate && (warm || worker.before.every((p) => !sameProcess(p, identity(p.pid)))) && listenerOwned(Number(model.url.port), candidate) && contains(await read2(model.url, sig, model.modelsSecretFile), model.expected))
        return true;
      try {
        await delay2(200, void 0, { signal: sig });
      } catch {
        return false;
      }
    }
    return false;
  }
  const timer = setInterval(() => {
    for (const [id, w] of workers)
      if (taskIdentity(w.pid, w.tid) !== w.start) {
        try {
          admission.settle(id, "uncertain", { reason: "Native control executor disappeared before its terminal receipt." });
        } catch {
        }
        workers.delete(id);
      }
  }, 500);
  timer.unref();
  const server = createServer(async (req, res) => {
    const reply = (status, data) => {
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(data));
    };
    try {
      if (req.socket.remoteAddress !== "127.0.0.1" || !timingSafeEqual(digest2(req.headers.authorization ?? ""), bearer)) {
        reply(401, { code: "NATIVE_AUTH" });
        return;
      }
      if (req.method !== "POST") {
        reply(404, { code: "NATIVE_ENDPOINT" });
        return;
      }
      const chunks = [];
      let n = 0;
      for await (const bytes of req) {
        n += bytes.length;
        if (n > 4096)
          throw new NodeAdmissionError(413, "NATIVE_BODY", "Body too large");
        chunks.push(bytes);
      }
      admission.snapshot();
      const body2 = record(JSON.parse(Buffer.concat(chunks).toString()));
      if (req.url === "/begin" || req.url === "/parent") {
        const action = body2.action;
        if (action !== "switch" && action !== "stop") {
          reply(400, { code: "NATIVE_ACTION" });
          return;
        }
        const pid = Number(body2.pid), tid = Number(body2.tid);
        if (!Number.isSafeInteger(pid) || !Number.isSafeInteger(tid) || pid <= 0 || tid <= 0 || typeof body2.start !== "string" || taskIdentity(pid, tid) !== body2.start || !Array.isArray(body2.enginePids) || body2.enginePids.length > 100) {
          reply(409, { code: "NATIVE_EXECUTOR" });
          return;
        }
        const before = body2.enginePids.flatMap((p) => identity(p) ?? []);
        for (const m of models) {
          const port = Number(m.url.port);
          if (!closedListener(port) && !before.some((p) => listenerOwned(port, p))) {
            reply(409, { code: "NATIVE_LISTENER_UNVERIFIED" });
            return;
          }
        }
        let job2;
        if (req.url === "/parent") {
          const match = /^yed1z-native-v1\.(\d+)\.([a-zA-Z0-9_-]+)\.(stop|switch)\.([0-9a-f]{64})$/.exec(String(body2.delegation));
          if (!match) {
            reply(401, { code: "NATIVE_DELEGATION" });
            return;
          }
          const payload = [match[1], match[2], match[3]].join("."), existing = admission.get(match[2]), d = delegates.get(payload);
          if (!existing) {
            reply(409, { code: "NATIVE_FENCED" });
            return;
          }
          job2 = existing;
          if (!job2 || job2.source === "native" || job2.generation !== Number(match[1]) || job2.generation !== admission.generation || job2.holder !== admission.holder || job2.status !== "running" || job2.kind !== "lifecycle" || match[3] !== body2.action || !config.resources.every((id3) => job2.resources.includes(id3)) || !timingSafeEqual(digest2(match[4]), digest2(signature(payload))) || !d || d.used) {
            reply(409, { code: "NATIVE_FENCED" });
            return;
          }
          d.used = true;
        } else {
          const id3 = "native-" + randomUUID3();
          job2 = admission.begin({ id: id3, kind: "lifecycle", source: "native", requestDigest: digest2(id3 + " " + action).toString("hex"), resources: config.resources }).job;
          try {
            if (action === "switch") {
              for (const m of models)
                if (m.modelsSecretFile !== void 0) nodeSecret(m.modelsSecretFile);
            }
            if (authorize) {
              const disconnected = new AbortController();
              const cancel = () => disconnected.abort();
              const signal = AbortSignal.any([shutdown.signal, disconnected.signal, AbortSignal.timeout(3e3)]);
              if (res.destroyed) cancel();
              signal.throwIfAborted();
              let refuse;
              const aborted = new Promise((_, reject) => {
                refuse = () => reject(signal.reason);
              });
              res.once("close", cancel);
              signal.addEventListener("abort", refuse, { once: true });
              try {
                await Promise.race([authorize(job2, action, signal), aborted]);
              } finally {
                res.removeListener("close", cancel);
                signal.removeEventListener("abort", refuse);
              }
              signal.throwIfAborted();
              admission.assertRunning(job2);
            }
          } catch {
            admission.settle(id3, "failed", { httpStatus: 503, reason: "Native admission refused before grant." });
            reply(503, { code: "NODE_BUSY" });
            return;
          }
        }
        const id2 = job2.id;
        const w2 = { pid, tid, start: body2.start, action, before };
        workers.set(id2, w2);
        if (action === "switch")
          for (const m of models) {
            const owner2 = before.find((p) => listenerOwned(Number(m.url.port), p));
            if (owner2 && contains(await read2(m.url, shutdown.signal, m.modelsSecretFile), m.expected))
              w2.previous = { model: m.expected, owner: owner2 };
          }
        admission.snapshot();
        const authorized = admission.get(id2);
        if (authorized?.status !== "running" || authorized.holder !== admission.holder || taskIdentity(pid, tid) !== w2.start) {
          reply(409, { code: "NATIVE_FENCED" });
          return;
        }
        reply(req.url === "/parent" ? 200 : 201, { id: id2, generation: job2.generation });
        return;
      }
      const id = String(body2.id), job = admission.get(id), w = workers.get(id);
      if (req.url !== "/settle" || !w || !job || job.status !== "running" || job.generation !== body2.generation || job.generation !== admission.generation || job.holder !== admission.holder) {
        reply(409, { code: "NATIVE_FENCED" });
        return;
      }
      workers.delete(id);
      const proof = record(body2.proof), delegated = delegates.get([job.generation, id, w.action].join("."));
      const terminal = (done) => {
        if (delegated?.used) {
          delegated.done.resolve(done);
          return;
        }
        admission.settle(id, done ? "completed" : "uncertain", { httpStatus: Number(proof.http) || void 0, reason: done ? "Original native worker returned and the previous executor stopped or the exact launching process owns the expected live listener." : "Native executor or effect could not be confirmed." });
      };
      if (proof.http === 200 && proof.ok === true && proof.transportLost === false) {
        void confirm(w, proof).then(terminal).catch(() => {
          try {
            terminal(false);
          } catch {
          }
        });
        reply(202, { observing: true });
        return;
      }
      terminal(false);
      reply(200, { status: "uncertain" });
    } catch (error) {
      reply(error instanceof NodeAdmissionError ? error.status : 400, { code: error instanceof NodeAdmissionError ? error.code : "NATIVE_INPUT" });
    }
  });
  server.once("close", () => {
    clearInterval(timer);
    shutdown.abort();
  });
  return { server, delegate, confirmDelegate, revoke };
}

// src/node-supervisor.ts
import { createHash as createHash4 } from "node:crypto";
import path2 from "node:path";
import { setTimeout as delay4 } from "node:timers/promises";

// src/strix-cold.ts
function needsStrixReclaim(resident2, normalReserveKiB, gpuActiveKiB) {
  if (resident2 === "strix-nixlab1214") return false;
  return normalReserveKiB + (resident2 === "strix-qwen" ? gpuActiveKiB : 0) < 112 * 1024 ** 2;
}

// src/node-pressure.ts
import { execFile as execFile3 } from "node:child_process";
import { setTimeout as delay3 } from "node:timers/promises";
var pair = ["01-EVO-X3", "02-EVO-X3"];
var GiB2 = 1024 * 1024;
async function collect(verifyStop) {
  const { readFileSync: readFileSync4, readdirSync: readdirSync2, statSync } = await import("node:fs");
  const { execFileSync } = await import("node:child_process");
  const read3 = (file) => readFileSync4(file, "utf8").trim();
  const node = read3("/proc/sys/kernel/hostname");
  const uid = process.getuid();
  const runtime = "/run/user/" + uid;
  const app = "/sys/fs/cgroup/user.slice/user-" + uid + ".slice/user@" + uid + ".service/app.slice/";
  if (!statSync(runtime).isDirectory()) throw new Error();
  const units = node === "01-EVO-X3" ? { "strix-nixlab1214": "yed1z-evo-resident.service", "strix-qwen": "qwen-gufo.service" } : { "strix-nixlab1214": "yed1z-evo-resident-rank1.service" };
  const guard = "evo-guard.service";
  const proofFields = verifyStop ? ["--all", "-p", "LoadState", "-p", "Job", "-p", "MainPID", "-p", "ControlPID"] : [];
  const raw = execFileSync("/usr/bin/systemctl", ["--user", "show", "-p", "Id", "-p", "ActiveState", ...proofFields, "--", guard, ...Object.values(units)], {
    timeout: 350,
    killSignal: "SIGKILL",
    encoding: "utf8",
    env: { XDG_RUNTIME_DIR: runtime, LC_ALL: "C" }
  });
  const states = new Map(raw.trim().split("\n\n").map((block) => {
    const fields = Object.fromEntries(block.split("\n").map((line) => line.split("=")));
    return [fields.Id, fields];
  }));
  const populated = (unit) => {
    if (!statSync(app + unit, { throwIfNoEntry: false })) return false;
    const events = read3(app + unit + "/cgroup.events");
    if (!/^frozen 0$/m.test(events) || !/^populated [01]$/m.test(events)) throw new Error();
    return /^populated 1$/m.test(events);
  };
  const guardActive = states.get(guard)?.ActiveState === "active" && populated(guard);
  const active2 = [];
  for (const [profile2, unit] of Object.entries(units)) {
    const state = states.get(unit)?.ActiveState;
    const used = populated(unit);
    if (state === "active" && used) active2.push(profile2);
    else if (used || state !== "inactive" && state !== "failed") active2.push("transition");
  }
  const resident2 = active2.length > 1 ? "conflict" : active2[0] ?? "none";
  let unitsStopped, listenersClear;
  if (verifyStop) {
    unitsStopped = Object.values(units).every((unit) => {
      const fields = states.get(unit);
      const collected = unit.startsWith("yed1z-evo-resident") && fields?.LoadState === "not-found" && fields.ActiveState === "inactive";
      return (fields?.LoadState === "loaded" || collected) && fields.Job === "" && fields.MainPID === "0" && fields.ControlPID === "0";
    });
    const ports = [19951, 19952, 19960];
    if (node === "01-EVO-X3") ports.push(18239, 18562);
    const filter = ports.map((port) => "sport = :" + port).join(" or ");
    listenersClear = execFileSync("/usr/bin/ss", ["-H", "-ltn", filter], {
      timeout: 150,
      killSignal: "SIGKILL",
      encoding: "utf8",
      env: { LC_ALL: "C" }
    }).trim() === "";
  }
  const archiving = readdirSync2(app).some((unit) => /^archivio-(?:evo|gufo)-.*\.service$/.test(unit) && populated(unit));
  const marker = statSync(runtime + "/evo-guard.cooldown", { throwIfNoEntry: false });
  const cooldownSeconds = marker ? Math.max(0, Math.min(600, Math.ceil((marker.mtimeMs + 6e5 - Date.now()) / 1e3))) : 0;
  const sensors = "/sys/class/hwmon/";
  const cpu = readdirSync2(sensors).find((hw) => read3(sensors + hw + "/name") === "k10temp");
  if (!cpu || read3(sensors + cpu + "/temp1_label") !== "Tctl") throw new Error();
  const cpuMilliC = Number(read3(sensors + cpu + "/temp1_input"));
  const pageKiB = Number(execFileSync("/usr/bin/getconf", ["PAGESIZE"], { timeout: 100, encoding: "utf8" })) / 1024;
  const zones = read3("/proc/zoneinfo").split(/^Node /m).filter((block) => /^\d+, zone\s+Normal$/m.test(block));
  const margins = zones.map((block) => {
    const pages = Number(/^\s*pages free\s+(\d+)$/m.exec(block)?.[1]);
    const cma = Number(/^\s*nr_free_cma\s+(\d+)$/m.exec(block)?.[1]);
    const min = Number(/^\s*min\s+(\d+)$/m.exec(block)?.[1]);
    return (pages - cma - min) * pageKiB;
  });
  const normalReserveKiB = Math.max(0, Math.min(...margins));
  const socket = statSync("/run/yed1z-evo-reclaim.sock", { throwIfNoEntry: false });
  let reclaimReady = false;
  if (socket?.isSocket() === true && socket.uid === uid && (socket.mode & 511) === 384) {
    try {
      const unit = read3("/etc/systemd/system/yed1z-evo-reclaim@.service");
      reclaimReady = Number(/^TasksMax=(\d+)$/m.exec(unit)?.[1]) >= 8;
    } catch {
    }
  }
  const mem = Object.fromEntries(Array.from(read3("/proc/meminfo").matchAll(/^(\w+):\s+(\d+) kB$/gm), (m) => [m[1], Number(m[2])]));
  const psiFull10 = Number(/^full avg10=([\d.]+) /m.exec(read3("/proc/pressure/memory"))?.[1]);
  console.log(JSON.stringify({
    node,
    guardActive,
    archiving,
    cooldownSeconds,
    resident: resident2,
    unitsStopped,
    listenersClear,
    availableKiB: mem.MemAvailable,
    freeKiB: mem.MemFree,
    cmaFreeKiB: mem.CmaFree,
    swapFreeKiB: mem.SwapFree,
    gpuActiveKiB: mem.GPUActive,
    normalReserveKiB,
    reclaimReady,
    psiFull10,
    cpuMilliC
  }));
}
var script = "await (" + collect.toString() + ")";
function probe(node, verifyStop = false, signal) {
  const local2 = node === pair[0];
  const args = local2 ? ["--input-type=module", "-"] : [
    "-T",
    "-S",
    "none",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=1",
    "-o",
    "ConnectionAttempts=1",
    "-o",
    "StrictHostKeyChecking=yes",
    "-o",
    "UpdateHostKeys=no",
    "-o",
    "ClearAllForwardings=yes",
    "-o",
    "ForwardAgent=no",
    "02-evo-x3-tb",
    "/usr/bin/env -i PATH=/usr/bin:/bin LC_ALL=C /usr/bin/node --input-type=module -"
  ];
  return new Promise((resolve, reject) => {
    const child = execFile3(local2 ? "/usr/bin/node" : "/usr/bin/ssh", args, {
      timeout: local2 ? 650 : 850,
      killSignal: "SIGKILL",
      maxBuffer: 4096,
      signal,
      env: { PATH: "/usr/bin:/bin", LC_ALL: "C" },
      encoding: "utf8"
    }, (err, stdout) => err ? reject(err) : resolve(stdout));
    child.stdin?.on("error", reject).end(script + (verifyStop ? "(true);\n" : "(false);\n"));
  });
}
var numeric2 = ["availableKiB", "freeKiB", "cmaFreeKiB", "swapFreeKiB", "gpuActiveKiB", "normalReserveKiB", "cpuMilliC", "cooldownSeconds"];
function parse(node, raw, verifyStop = false) {
  const s = JSON.parse(raw);
  if (s?.node !== node || typeof s.guardActive !== "boolean" || typeof s.archiving !== "boolean" || s.reclaimReady !== void 0 && typeof s.reclaimReady !== "boolean" || verifyStop && (s.unitsStopped !== true || s.listenersClear !== true) || !["none", "transition", "conflict", "strix-qwen", "strix-nixlab1214"].includes(s.resident) || numeric2.some((k) => !Number.isSafeInteger(s[k]) || s[k] < 0) || s.cooldownSeconds > 600 || !Number.isFinite(s.psiFull10) || s.psiFull10 < 0 || s.psiFull10 > 100 || s.cpuMilliC < 1e3 || s.cpuMilliC > 14e4) throw new Error("Invalid node sample");
  return Object.freeze({
    node,
    guardActive: s.guardActive,
    archiving: s.archiving,
    resident: s.resident,
    cooldownSeconds: s.cooldownSeconds,
    availableKiB: s.availableKiB,
    freeKiB: s.freeKiB,
    cmaFreeKiB: s.cmaFreeKiB,
    swapFreeKiB: s.swapFreeKiB,
    gpuActiveKiB: s.gpuActiveKiB,
    normalReserveKiB: s.normalReserveKiB,
    reclaimReady: s.reclaimReady,
    psiFull10: s.psiFull10,
    cpuMilliC: s.cpuMilliC
  });
}
function resident(nodes) {
  const [a, b] = nodes;
  if (a?.node !== pair[0] || b?.node !== pair[1]) return "conflict";
  if (a.resident === "strix-nixlab1214" && b.resident === a.resident) return a.resident;
  if (b.resident === "none" && (a.resident === "none" || a.resident === "strix-qwen")) return a.resident;
  return "conflict";
}
function unavailable(nodes) {
  if (nodes.length !== 2) return nodes[0]?.node === pair[0] ? "PRESSURE_SAMPLE_02" : "PRESSURE_SAMPLE_01";
  if (nodes.some((n) => !n.guardActive)) return "PRESSURE_GUARD";
  if (nodes.some((n) => n.cooldownSeconds)) return "PRESSURE_COOLDOWN";
  if (nodes.some((n) => n.archiving)) return "PRESSURE_ARCHIVE";
  if (resident(nodes) === "conflict") return "PRESSURE_RESIDENT_CONFLICT";
}
function pressure(n) {
  const net = n.availableKiB - n.cmaFreeKiB;
  const spare = n.freeKiB - n.cmaFreeKiB;
  if (n.cpuMilliC >= 95e3) return "PRESSURE_THERMAL";
  if (n.gpuActiveKiB >= 110 * GiB2 || n.gpuActiveKiB >= 107 * GiB2 && n.cmaFreeKiB > 5 * GiB2 && net < 3 * GiB2) return "PRESSURE_GPU";
  if (n.normalReserveKiB === 0 || n.normalReserveKiB < 256 * 1024 && (net < 2 * GiB2 || n.psiFull10 >= 1 || n.swapFreeKiB < 2 * GiB2)) return "PRESSURE_NORMAL";
  if (n.availableKiB < 8 * GiB2 || net < 1.5 * GiB2 && spare < 2 * GiB2) return "PRESSURE_RAM";
  if (n.psiFull10 >= 0.5 && n.swapFreeKiB < 3.25 * GiB2 && n.availableKiB < 18 * GiB2 || n.psiFull10 >= 5 || n.psiFull10 >= 1 && (n.swapFreeKiB < 4 * GiB2 || n.availableKiB < 18 * GiB2 || net < 5 * GiB2)) return "PRESSURE_PSI";
  if (n.swapFreeKiB < 2 * GiB2 && n.availableKiB < 18 * GiB2) return "PRESSURE_SWAP";
}
function cold(n, target) {
  if (target === "strix-qwen" && n.node === pair[1]) return;
  const ds = target === "strix-nixlab1214";
  if (ds && n.reclaimReady === false && needsStrixReclaim(n.resident, n.normalReserveKiB, n.gpuActiveKiB)) return "PRESSURE_COLD_NORMAL";
  if (n.resident !== "none") return;
  if (n.availableKiB < (ds ? 115 : 100) * GiB2 || n.availableKiB - n.cmaFreeKiB < (ds ? 102 : 88) * GiB2) return "PRESSURE_COLD_RAM";
  if (n.swapFreeKiB < 4 * GiB2) return "PRESSURE_COLD_SWAP";
  if (n.gpuActiveKiB > 2 * GiB2) return "PRESSURE_COLD_GPU";
  if (n.psiFull10 >= 1) return "PRESSURE_COLD_PSI";
}
function hasResident({ nodes }) {
  const profile2 = resident(nodes);
  return profile2 !== "none" && profile2 !== "conflict";
}
function shouldDrain({ nodes, ok, reason }) {
  return !ok && !unavailable(nodes) && nodes.some((n) => n.resident !== "none" && pressure(n) === reason);
}
function assess(nodes, target, operation) {
  let reason = unavailable(nodes) || nodes.map(pressure).find(Boolean);
  if (!reason && target && operation === "inference" && target !== resident(nodes)) reason = "PRESSURE_RESIDENT_MISMATCH";
  if (!reason && target && operation === "recipe") reason = nodes.map((n) => cold(n, target)).find(Boolean);
  return { ok: !reason, reason: reason ?? "OK", nodes: [...nodes] };
}
var NodePressureGuard = class {
  read;
  pending;
  cached;
  constructor(read3 = probe) {
    this.read = read3;
  }
  /** Never share a stop proof with a probe already in flight at controller exit.
   * The OS cooldown and residual pressure still veto any subsequent admission. */
  async confirmStopped(signal) {
    const start = performance.now();
    const samples = Promise.all(pair.map(async (node) => {
      try {
        const s = parse(node, await this.read(node, true, signal), true);
        return s.guardActive && !s.archiving && s.resident === "none" && s.gpuActiveKiB <= 2 * GiB2;
      } catch {
        return false;
      }
    }));
    const result = await Promise.race([samples, delay3(1e3, void 0, { signal, ref: false })]);
    return !signal.aborted && performance.now() - start < 1e3 && result?.every(Boolean) === true;
  }
  async check(fresh = false, target, operation) {
    const now = performance.now();
    if (!this.pending && !fresh && this.cached && this.cached.until > now) return assess(this.cached.nodes, target, operation);
    this.pending ??= Promise.all(pair.map(async (node) => {
      try {
        return parse(node, await this.read(node));
      } catch {
        return void 0;
      }
    })).then((samples) => {
      if (performance.now() - now >= 1e3) {
        this.cached = void 0;
        return void 0;
      }
      const nodes2 = samples.filter((s) => !!s);
      this.cached = { nodes: nodes2, until: now + 2e3 };
      return nodes2;
    }).finally(() => {
      this.pending = void 0;
    });
    const nodes = await this.pending;
    return nodes ? assess(nodes, target, operation) : { ok: false, reason: "PRESSURE_SAMPLE_STALE", nodes: [] };
  }
};

// src/node-supervisor.ts
var targets = ["strix-qwen", "strix-nixlab1214"];
function validateDomain(options) {
  const config = options.pressureGuard;
  if (config === void 0 || config.profile === "rtx-3090-v1") return;
  const admission = options.admission;
  const ids = ["strix01-memory", "strix02-memory"];
  const pair2 = (groups) => !!groups && groups.length === 2 && ids.every((id) => groups.includes(id));
  if (config?.profile !== "dual-strix-v1" || !admission?.statePath || admission.statePath === ":memory:" || !pair2(admission.resources?.map((r) => r.id)) || admission.resources.some((r) => r.capacity !== 1) || !pair2(options.inferenceResources) || options.nativeAdmission || options.modelUpstreams || options.kind !== "openai" || !options.adminToken || Object.keys(options.engineMounts ?? {}).length !== targets.length || Object.keys(options.lifecycleActions ?? {}).length !== targets.length || targets.some((id) => !pair2(options.engineMounts?.[id]?.resources) || !pair2(options.lifecycleActions?.[id]?.resources) || options.lifecycleActions?.[id]?.kind !== "recipe") || !Array.isArray(config.release?.argv) || !config.release.argv.every((v) => typeof v === "string" && v && !v.includes("\0")) || !path2.isAbsolute(config.release.argv[0] ?? "") || !path2.isAbsolute(config.release.cwd))
    throw new Error("Dominio Dual Strix incompleto. Servono due risorse esclusive, journal persistente e ricette registrate.");
}
function reservedCommand(job, argv) {
  if (!job.lifecycleAction || job.kind !== "lifecycle") throw new Error("Prenotazione ricetta mancante.");
  return [
    "/usr/bin/env",
    "YED1Z_ADMITTED_JOB=" + job.id,
    "YED1Z_ADMITTED_GENERATION=" + job.generation,
    "YED1Z_ADMITTED_ACTION=" + job.lifecycleAction,
    ...argv
  ];
}
var NodeSupervisor = class {
  timer;
  abort = new AbortController();
  pressureSince;
  lastPressure;
  previousSignal = "";
  admission;
  guard;
  config;
  constructor(admission, config, guard = new NodePressureGuard()) {
    this.admission = admission;
    this.config = config;
    this.guard = guard;
  }
  async sample(fresh, target, operation) {
    const sample = await this.guard.check(fresh, target, operation);
    const until = this.admission.pressureCooldownUntil();
    const state = !Number.isSafeInteger(until) || until > Date.now() ? { ...sample, ok: false, reason: "PRESSURE_RECOVERY", cooldownUntil: until } : sample;
    if (state.reason !== this.previousSignal) {
      this.previousSignal = state.reason;
      process.stderr.write(JSON.stringify({ event: "node.pressure", reason: state.reason }) + "\n");
    }
    return state;
  }
  async observe() {
    return {
      ...await this.sample(false),
      profile: this.config.profile,
      ...this.admission.coldStartDeferred() ? { coldStartDeferred: true } : {}
    };
  }
  async authorize(job, target, signal) {
    const denied = (code) => new NodeAdmissionError(503, "NODE_BUSY", "Ammissione sospesa per proteggere la memoria dei nodi (" + code + ").");
    if (!targets.includes(target)) throw denied("PRESSURE_TARGET");
    const result = await this.sample(true, target, job.kind === "lifecycle" ? "recipe" : "inference").catch((error) => {
      if (error instanceof NodeAdmissionError) throw error;
      throw denied("PRESSURE_UNAVAILABLE");
    });
    signal.throwIfAborted();
    this.admission.assertRunning(job);
    if (job.kind === "lifecycle" && target === "strix-nixlab1214" && this.admission.coldStartDeferred())
      throw new NodeAdmissionError(503, "NODE_COLD_RESERVE", "Avvio DeepSeek in pausa dopo il rifiuto del controllo memoria. Riprova tra due minuti.");
    if (!result.ok) throw denied(result.reason);
  }
  /** Exit 76 means the guarded controller failed to start DeepSeek and
   * confirmed shutdown on both ranks. Verify independently under the lease. */
  async confirmFailedStartup(job, revision, result, signal) {
    if (job.kind !== "lifecycle" || job.lifecycleAction !== "strix-nixlab1214" || result.exitCode !== 76 || result.signal || result.timedOut || result.cancelled) return;
    const start = performance.now();
    const scoped = AbortSignal.any([signal, this.abort.signal, AbortSignal.timeout(3500)]);
    for (let pass = 0; pass < 2; pass++) {
      if (pass) await delay4(1e3, void 0, { signal: scoped });
      scoped.throwIfAborted();
      this.admission.assertRunning(job);
      if (!await this.guard.confirmStopped(scoped)) return;
    }
    scoped.throwIfAborted();
    if (performance.now() - start >= 3500) return;
    return this.admission.failStoppedStartup(job, revision);
  }
  start() {
    const schedule = (ms) => {
      if (this.abort.signal.aborted) return;
      this.timer = setTimeout(() => {
        void this.tick().then((resident2) => schedule(resident2 ? 5e3 : 3e4), () => {
          this.pressureSince = void 0;
          schedule(1e4);
        });
      }, ms);
      this.timer.unref();
    };
    schedule(5e3);
  }
  close() {
    clearTimeout(this.timer);
    this.abort.abort();
  }
  async tick() {
    const state = await this.sample(true);
    const resident2 = hasResident(state);
    if (!shouldDrain(state) || this.abort.signal.aborted) {
      this.pressureSince = void 0;
      return resident2;
    }
    const now = performance.now();
    const snapshot = this.admission.snapshot();
    if (!this.lastPressure || now - this.lastPressure.at > 15e3 || this.lastPressure.resident !== state.nodes[0].resident || this.lastPressure.revision !== snapshot.admissionRevision) this.pressureSince = now;
    this.lastPressure = { at: now, resident: state.nodes[0].resident, revision: snapshot.admissionRevision };
    this.pressureSince ??= now;
    if (now - this.pressureSince < 4500) return true;
    if (snapshot.activeRequests || snapshot.uncertainRequests) return true;
    this.pressureSince = void 0;
    await this.drain(state);
    return true;
  }
  async drain(state) {
    const { argv, cwd } = this.config.release;
    const requestDigest = createHash4("sha256").update(JSON.stringify({ action: "pressure-release", argv, cwd })).digest("hex");
    const { job } = this.admission.begin({ kind: "lifecycle", lifecycleAction: "pressure-release", requestDigest });
    let dispatched = false;
    try {
      const confirm = await this.sample(true);
      this.abort.signal.throwIfAborted();
      this.admission.assertRunning(job);
      if (!shouldDrain(confirm) || confirm.nodes[0].resident !== state.nodes[0].resident) {
        this.admission.settle(job.id, "cancelled", { reason: "Pressione non confermata, nessun arresto." });
        return;
      }
      dispatched = true;
      const result = await runProcess(reservedCommand(job, argv), { cwd, signal: this.abort.signal, timeoutMs: 18e4 });
      const after = result.ok ? await this.guard.check(true) : void 0;
      const stopped = after?.nodes.length === 2 && after.nodes.every((n) => n.resident === "none");
      const status = result.ok && stopped ? "completed" : result.exitCode === 75 && !result.timedOut && !result.cancelled ? "failed" : "uncertain";
      this.admission.settle(job.id, status, { reason: state.reason });
      process.stderr.write(JSON.stringify({ event: "node.pressure_release", status, reason: state.reason }) + "\n");
    } catch {
      this.admission.settle(job.id, dispatched ? "uncertain" : "cancelled", { reason: state.reason });
    }
  }
};

// src/node-bridge.ts
var openAI = /* @__PURE__ */ new Map([["/v1/models", "GET"], ["/v1/chat/completions", "POST"], ["/v1/embeddings", "POST"], ["/v1/responses", "POST"]]);
var ollama = /* @__PURE__ */ new Map([["/api/tags", "GET"], ["/api/show", "POST"], ["/api/chat", "POST"], ["/api/embed", "POST"]]);
var digest = (input) => createHash5("sha256").update(input).digest();
var hash = (input) => createHash5("sha256").update(input).digest("hex");
function endpoint(value2) {
  const result = new URL(value2);
  if (!["http:", "https:"].includes(result.protocol) || result.username || result.password || result.search || result.hash) throw new Error("Usa la base HTTP del motore, senza credenziali o query.");
  return result;
}
function generation(req, required) {
  const value2 = req.headers["x-yed1z-node-generation"];
  if (value2 === void 0 && !required) return;
  if (typeof value2 !== "string" || !/^\d{1,15}$/.test(value2) || !Number.isSafeInteger(Number(value2)) || Number(value2) < 1) throw new NodeAdmissionError(409, "NODE_GENERATION_REQUIRED", "Leggi /health e invia X-Yed1z-Node-Generation prima di controllare il nodo.");
  return Number(value2);
}
async function body(req, maximum = 7 * 1024 * 1024) {
  const chunks = [];
  let bytes = 0;
  for await (const part of req) {
    bytes += part.length;
    if (bytes > maximum) throw new NodeAdmissionError(413, "NODE_BODY", "Richiesta troppo grande.");
    chunks.push(Buffer.from(part));
  }
  return Buffer.concat(chunks);
}
function completionObserver(route, contentType, httpStatus, completed) {
  const checksum = createHash5("sha256");
  const lines = /event-stream|ndjson/.test(contentType);
  let pending = "", json = "", tooLarge = false, terminal = false, streamEnded = false, recorded = false;
  const record2 = (confirmed) => {
    if (recorded) return;
    completed(confirmed, checksum.copy().digest("hex"));
    recorded = true;
  };
  const inspect = (value2) => {
    if (!value2 || typeof value2 !== "object") return;
    const v = value2;
    if (v.done === true || ["completed", "incomplete", "failed", "cancelled"].includes(v.status) || ["response.completed", "response.failed", "response.incomplete"].includes(v.type)) terminal = true;
    if (Array.isArray(v.choices) && v.choices.length && v.choices.every((choice) => typeof choice.finish_reason === "string" && choice.finish_reason)) terminal = true;
    if (route.endsWith("/embeddings") && Array.isArray(v.data) || route.endsWith("/embed") && Array.isArray(v.embeddings)) terminal = true;
  };
  const line = (text) => {
    let value2 = text.trim();
    if (value2.startsWith("data:")) value2 = value2.slice(5).trim();
    if (value2 === "[DONE]") {
      terminal = true;
      streamEnded = true;
      return;
    }
    try {
      inspect(JSON.parse(value2));
    } catch {
    }
  };
  return new Transform({
    transform(chunk, _encoding, callback) {
      checksum.update(chunk);
      const text = chunk.toString("utf8");
      if (lines) {
        pending += text;
        let index;
        while ((index = pending.indexOf("\n")) >= 0) {
          line(pending.slice(0, index));
          pending = pending.slice(index + 1);
        }
        if (Buffer.byteLength(pending) > 1024 * 1024) {
          tooLarge = true;
          pending = "";
        }
      } else if (!tooLarge) {
        json += text;
        if (Buffer.byteLength(json) > 16 * 1024 * 1024) {
          tooLarge = true;
          json = "";
        }
      }
      if (streamEnded && !tooLarge && httpStatus >= 200 && httpStatus < 300) {
        try {
          record2(true);
        } catch (error) {
          callback(error instanceof Error ? error : new Error("Node receipt failed."));
          return;
        }
      }
      callback(null, chunk);
    },
    flush(callback) {
      try {
        if (lines && pending) line(pending);
        if (!lines && !tooLarge) {
          try {
            inspect(JSON.parse(json));
          } catch {
          }
        }
        record2(httpStatus >= 400 && httpStatus < 500 || httpStatus >= 200 && httpStatus < 300 && terminal && !tooLarge);
        callback();
      } catch (error) {
        callback(error instanceof Error ? error : new Error("Node receipt failed."));
      }
    }
  });
}
function inferenceOutput(response) {
  return new Writable({
    write(chunk, _encoding, callback) {
      if (response.destroyed || response.writableEnded) {
        callback();
        return;
      }
      let settled = false;
      const next = () => {
        if (settled) return;
        settled = true;
        response.removeListener("close", next);
        callback();
      };
      response.once("close", next);
      response.write(chunk, (error) => {
        if (error && !response.destroyed) response.destroy();
        next();
      });
    },
    final(callback) {
      if (!response.destroyed && !response.writableEnded) response.end();
      callback();
    }
  });
}
async function generatedTokens(selected, secret, parent) {
  const signal = AbortSignal.any([parent, AbortSignal.timeout(900)]);
  try {
    const url2 = new URL(selected);
    url2.pathname = url2.pathname.replace(/\/(?:v1|api)\/?$/, "").replace(/\/$/, "") + "/metrics";
    const response = await pinnedFetch(url2, { signal, headers: secret ? { authorization: "Bearer " + secret } : {} });
    if (!response.ok) {
      await response.body?.cancel();
      return;
    }
    const text = await readBoundedText(response, signal, 128 * 1024);
    const running = /^tensorfold:requests_running[ \t]+1(?:\.0+)?\r?$/m;
    const generated = /^tensorfold:generation_tokens_running[ \t]+(\d{1,9})\r?$/m.exec(text);
    if (running.test(text) && generated) return Number(generated[1]);
  } catch {
  }
}
async function assertIdleEngine(mount, selected, secret, parent) {
  const names = mount === "strix-qwen" ? ["llamacpp:requests_processing", "llamacpp:requests_deferred"] : ["tensorfold:requests_running", "tensorfold:requests_waiting"];
  const signal = AbortSignal.any([parent, AbortSignal.timeout(1200)]);
  try {
    const response = await pinnedFetch(new URL("/metrics", selected), { signal, headers: secret ? { authorization: "Bearer " + secret } : {} });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error();
    }
    const text = await readBoundedText(response, signal, 128 * 1024);
    const seen = /* @__PURE__ */ new Set();
    for (const line of text.split(/\r?\n/)) {
      const [key, value2, ...extra] = line.trim().split(/\s+/);
      if (!names.includes(key)) continue;
      if (extra.length || seen.has(key) || !/^0(?:\.0+)?$/.test(value2)) throw new Error();
      seen.add(key);
    }
    if (seen.size !== names.length) throw new Error();
  } catch {
    throw new NodeAdmissionError(503, "NODE_BUSY", "Coda del motore occupata o non verificabile. Nessuna richiesta inoltrata.");
  }
}
function upstreamKey(item) {
  if (item.secretFile !== void 0) {
    const url2 = endpoint(item.upstream);
    if (url2.protocol !== "http:" || url2.hostname !== "127.0.0.1" || !url2.port || item.secretEnv !== void 0)
      throw new Error("La credenziale privata del nodo richiede un motore locale.");
    return nodeSecret(item.secretFile);
  }
  return item.secretEnv ? process.env[item.secretEnv] : void 0;
}
function createNodeBridge(options, guard, hardware) {
  validateDomain(options);
  if (!["openai", "ollama"].includes(options.kind)) throw new Error("Protocollo nodo non valido.");
  const upstream = endpoint(options.upstream);
  if (options.token.length < 24) throw new Error("La chiave del nodo deve avere almeno 24 caratteri.");
  if (options.adminToken !== void 0 && (options.adminToken.length < 24 || options.adminToken === options.token)) throw new Error("La chiave di controllo deve essere distinta e avere almeno 24 caratteri.");
  if (Object.keys(options.lifecycleActions ?? {}).some((id) => !/^[A-Za-z0-9_-]{1,80}$/.test(id))) throw new Error("ID ricetta nodo non valido.");
  if (Object.keys(options.engineMounts ?? {}).some((id) => !/^[-a-zA-Z0-9_]{1,80}$/.test(id))) throw new Error("ID mount del nodo non valido.");
  for (const item of [...Object.values(options.modelUpstreams ?? {}), ...Object.values(options.engineMounts ?? {})]) {
    endpoint(item.upstream);
    if (item.secretFile !== void 0) upstreamKey(item);
    if (item.secretEnv && !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(item.secretEnv)) throw new Error("Variabile credenziale non valida.");
  }
  for (const action of Object.values(options.lifecycleActions ?? {})) if (action.kind === "recipe" && (!Array.isArray(action.argv) || !action.argv.length || !path3.isAbsolute(action.argv[0]) || !path3.isAbsolute(action.cwd) || !action.readiness?.expectedModel)) throw new Error("Ricetta locale e readiness del nodo non valide.");
  const timeoutMs = options.timeoutMs ?? 6e5;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 36e5) throw new Error("Timeout nodo non valido.");
  const expected2 = digest("Bearer " + options.token), admin = options.adminToken ? digest("Bearer " + options.adminToken) : void 0;
  const routes = options.kind === "openai" ? openAI : ollama;
  const cudaGuard = options.pressureGuard?.profile === "rtx-3090-v1" ? new CudaPressureGuard(options, hardware) : void 0;
  const admission = new NodeAdmission(options.admission?.statePath, options.admission?.resources);
  const supervisor = options.pressureGuard?.profile === "dual-strix-v1" ? new NodeSupervisor(admission, options.pressureGuard, guard) : void 0;
  const cuda = cudaGuard && new CudaSupervisor(admission, cudaGuard);
  const protectedNode = cuda ?? supervisor;
  let incoming = 0;
  const native = options.nativeAdmission && nativeAdmissionServer(admission, options.nativeAdmission, cuda && ((j, a, s) => cuda.authorize(j, a, s)));
  const active2 = /* @__PURE__ */ new Map();
  const monitors = /* @__PURE__ */ new Map();
  const server = createServer2(async (req, res) => {
    const fail = (status, code, message, extra) => {
      if (!res.headersSent) res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...code === "NODE_BUSY" ? { "Retry-After": "1" } : {} });
      res.end(JSON.stringify({ error: { code, message }, ...extra }));
    };
    const supplied = digest(req.headers.authorization ?? "");
    const isAdmin = !!admin && timingSafeEqual2(admin, supplied);
    if (!timingSafeEqual2(expected2, supplied) && !isAdmin) {
      fail(401, "NODE_AUTH", "Chiave del nodo richiesta.");
      return;
    }
    const json = (value2, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(value2));
    };
    const controller = new AbortController();
    let drainInference = false, inferenceConfirmed = false;
    res.on("close", () => {
      if (!res.writableFinished && (!drainInference || inferenceConfirmed)) controller.abort();
    });
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMs)]);
    let job;
    let attempt;
    let slot = false, beforeDispatch = true;
    try {
      if (req.method === "GET" && (req.url === "/health" || req.url === "/load")) {
        const id = req.headers["x-yed1z-observe-job"];
        const monitor = req.url === "/load" && typeof id === "string" && monitors.get(id);
        const [generated, pressure2] = await Promise.all([monitor ? monitor.sample() : void 0, protectedNode?.observe()]);
        const current = admission.snapshot();
        const inference = monitor && monitors.get(monitor.job.id) === monitor && admission.get(monitor.job.id)?.status === "running" ? { id: monitor.job.id, generation: monitor.job.generation, running: true, generated } : void 0;
        json({
          ok: true,
          kind: options.kind,
          scope: "registered-ingress",
          ...current,
          inference,
          pressure: pressure2,
          ...pressure2 && !pressure2.ok ? { capacity: 0 } : {},
          ...pressure2?.profile === "rtx-3090-v1" && pressure2.ok && pressure2.nodes[0]?.resident && !current.uncertainRequests ? { residentModel: pressure2.nodes[0].resident } : {}
        });
        return;
      }
      if (req.method === "GET" && req.url === "/telemetry") {
        json(await collectLocalTelemetry(signal));
        return;
      }
      if (req.method === "GET" && req.url === "/node/v1/jobs") {
        json({ jobs: admission.jobs().slice(0, 200), generation: admission.generation, truncated: admission.jobs().length > 200 });
        return;
      }
      const jobRoute = /^\/node\/v1\/jobs\/([A-Za-z0-9._:-]{1,128})(?:\/(cancel|reconcile))?$/.exec(req.url ?? "");
      if (jobRoute) {
        const found = admission.get(jobRoute[1]);
        if (!found) throw new NodeAdmissionError(404, "NODE_JOB", "Lavoro non trovato.");
        if (req.method === "GET" && !jobRoute[2]) {
          json({ job: found, generation: admission.snapshot().generation });
          return;
        }
        if (req.method !== "POST" || !jobRoute[2]) throw new NodeAdmissionError(405, "NODE_METHOD", "Metodo non ammesso.");
        if (!isAdmin) throw new NodeAdmissionError(403, "NODE_CONTROL_AUTH", "Chiave di controllo operatore richiesta.");
        const expectedGeneration = generation(req, true);
        if (expectedGeneration !== admission.generation) throw new NodeAdmissionError(409, "NODE_FENCED", "La generazione del nodo \xE8 cambiata.");
        if (jobRoute[2] === "cancel") {
          await body(req, 8192);
          active2.get(found.id)?.abort(new Error("Node cancellation requested."));
          admission.settle(found.id, "uncertain", { reason: "Annullamento richiesto; la chiusura del trasporto non conferma la fine del calcolo." });
          const current = admission.get(found.id);
          json({ job: current, terminationConfirmed: ["completed", "failed", "cancelled"].includes(current.status) }, 202);
          return;
        }
        const input = JSON.parse((await body(req, 8192)).toString("utf8"));
        json({ job: admission.reconcile(found.id, { ...input, expectedGeneration }) });
        return;
      }
      const actionRoute = /^\/node\/v1\/lifecycle\/([A-Za-z0-9_-]{1,80})$/.exec(req.url ?? "");
      if (actionRoute && req.method === "POST") {
        if (!isAdmin) throw new NodeAdmissionError(403, "NODE_CONTROL_AUTH", "Chiave di controllo operatore richiesta.");
        const action = options.lifecycleActions && Object.hasOwn(options.lifecycleActions, actionRoute[1]) ? options.lifecycleActions[actionRoute[1]] : void 0;
        if (!action) throw new NodeAdmissionError(404, "NODE_ACTION", "Ricetta del nodo non registrata.");
        const payload2 = (await body(req, 8192)).toString("utf8");
        if (payload2.trim() && JSON.stringify(JSON.parse(payload2)) !== "{}") throw new NodeAdmissionError(400, "NODE_ACTION", "Il client pu\xF2 selezionare soltanto una ricetta registrata, senza modificarla.");
        const revision = req.headers["x-yed1z-residency-revision"], scope = req.headers["x-yed1z-residency-groups"];
        let residency;
        if (revision !== void 0 || scope !== void 0) {
          if (typeof revision !== "string" || !/^\d+$/.test(revision) || !Number.isSafeInteger(Number(revision)) || typeof scope !== "string") throw new NodeAdmissionError(400, "RESIDENCY_FENCE", "Precondizioni residenza non valide.");
          residency = { revision: Number(revision), groups: scope.split(",").sort() };
        }
        attempt = typeof req.headers["x-yed1z-job-id"] === "string" ? req.headers["x-yed1z-job-id"] : void 0;
        const result = admission.begin({ residency, id: attempt, lifecycleAction: actionRoute[1], requestDigest: hash(JSON.stringify({ action: actionRoute[1], definition: action })), kind: "lifecycle", resources: action.resources, expectedGeneration: generation(req, true) });
        if (result.duplicate) {
          fail(409, "NODE_JOB_EXISTS", "Operazione gi\xE0 registrata: consulta la ricevuta; nessun reinvio.", { job: result.job });
          return;
        }
        job = result.job;
        active2.set(job.id, controller);
        res.setHeader("X-Yed1z-Job-Id", job.id);
        res.setHeader("X-Yed1z-Node-Generation", admission.generation);
        if (supervisor) await supervisor.authorize(job, actionRoute[1], signal);
        if (cuda && action.kind !== "recipe") await cuda.authorize(
          job,
          action.kind,
          signal,
          action.kind === "switch" ? String(action.spec.expectedModel) : void 0
        );
        let nativeDispatched = false;
        if (action.kind === "switch") {
          const lease = job;
          const token = native?.delegate(lease, "switch", action.spec.switchUrl);
          const spec = nodeEngineSpec(token ? { ...action.spec, switchSecret: token, switchSecretEnv: void 0, lifecycleSecretEnv: void 0 } : action.spec);
          if (cuda) {
            await ensureHttpEngine(spec, signal, void 0, {
              shutdown: signal,
              beforeDispatch: () => cuda.authorize(lease, "switch", signal, String(spec.expectedModel)),
              onDispatch() {
                beforeDispatch = false;
                nativeDispatched = true;
              }
            });
          } else {
            beforeDispatch = false;
            await ensureHttpEngine(spec, signal, (phase) => {
              if (token && phase === "switching") nativeDispatched = true;
            });
          }
        } else if (action.kind === "stop") {
          beforeDispatch = false;
          const token = native?.delegate(job, "stop", action.spec.url);
          nativeDispatched = Boolean(token);
          await stopStrataEngine(token ? { ...action.spec, secret: token, secretEnv: void 0 } : action.spec, signal);
        } else if (!await isEngineReady(action.readiness, signal)) {
          if (supervisor) await supervisor.authorize(job, actionRoute[1], signal);
          const revision2 = supervisor && admission.snapshot().admissionRevision;
          beforeDispatch = false;
          const result2 = await runProcess(supervisor ? reservedCommand(job, action.argv) : action.argv, { cwd: action.cwd, signal, timeoutMs: action.readiness.timeoutMs ?? 3e5 });
          if (supervisor && result2.exitCode === 75 && !result2.timedOut && !result2.cancelled) {
            beforeDispatch = true;
            throw new NodeAdmissionError(503, "NODE_BUSY", "Il controller ha rifiutato il cambio prima di avviare o fermare un modello.");
          }
          if (supervisor && revision2 !== void 0 && job.lifecycleAction === "strix-nixlab1214" && result2.exitCode === 77 && !result2.timedOut && !result2.cancelled && !result2.signal && !signal.aborted) {
            const receipt = admission.deferColdStart(job, revision2);
            res.setHeader("Retry-After", "120");
            fail(
              503,
              "NODE_COLD_RESERVE",
              "Avvio DeepSeek rinviato. Il controllo della memoria non ha confermato il margine necessario. Riprova tra due minuti.",
              { operationId: receipt.id, admitted: false }
            );
            return;
          }
          if (!result2.ok) {
            const stopped = supervisor && revision2 !== void 0 && await supervisor.confirmFailedStartup(job, revision2, result2, signal);
            if (!stopped) throw new Error("La ricetta registrata del motore non si \xE8 conclusa.");
            fail(
              503,
              "NODE_START_FAILED_STOPPED",
              "Avvio di DeepSeek fallito. I motori sono fermi su entrambi i nodi. Pausa di sicurezza di 10 minuti.",
              { operationId: stopped.id, terminationConfirmed: true, job: stopped }
            );
            return;
          }
          await waitEngineReady(action.readiness, signal);
        }
        if (native) await native.confirmDelegate(job, signal, nativeDispatched);
        admission.settle(job.id, "completed");
        json({ ok: true, job: admission.get(job.id), terminationConfirmed: true });
        return;
      }
      const mounted = /^\/engines\/([a-zA-Z0-9_-]{1,80})(\/metrics|\/(?:v1|api)\/[^/?]+(?:\/[^/?]+)?)$/.exec(req.url ?? "");
      const mount = mounted && options.engineMounts && Object.hasOwn(options.engineMounts, mounted[1]) ? options.engineMounts[mounted[1]] : void 0;
      const route = mount && mounted ? mounted[2] : req.url ?? "";
      const readCounters = !!mount && options.kind === "openai" && route === "/metrics" && req.method === "GET";
      if (!readCounters && routes.get(route) !== req.method) {
        fail(404, "NODE_ENDPOINT", "Endpoint non disponibile.");
        return;
      }
      const mutating = req.method === "POST" && route !== "/api/show";
      if (mutating) {
        attempt = typeof req.headers["x-yed1z-job-id"] === "string" ? req.headers["x-yed1z-job-id"] : void 0;
        if (protectedNode) {
          if (supervisor && !mount) throw new NodeAdmissionError(400, "NODE_TARGET", "Seleziona un motore registrato.");
          if (incoming >= 4) {
            res.setHeader("Connection", "close");
            throw new NodeAdmissionError(503, "NODE_BUSY", "Troppe richieste contemporanee al nodo.");
          }
          incoming++;
          slot = true;
        }
      }
      const payload = await body(req, req.method === "GET" ? 0 : void 0);
      let selected = mount ? endpoint(mount.upstream) : upstream;
      let secret = mount ? upstreamKey(mount) : options.upstreamToken;
      let resources = mount?.resources ?? options.inferenceResources;
      if (mount?.secretEnv && !secret) throw new NodeAdmissionError(503, "NODE_CONFIG", "Credenziale del motore configurato non disponibile.");
      if (mutating) {
        const parsed = JSON.parse(payload.toString("utf8"));
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new NodeAdmissionError(400, "NODE_BODY", "Richiesta modello non valida.");
        if (protectedNode) {
          if (parsed.n !== void 0 && parsed.n !== 1 || parsed.best_of !== void 0 && parsed.best_of !== 1)
            throw new NodeAdmissionError(400, "NODE_BATCH", "Il nodo consente una generazione per prenotazione.");
        }
        if (supervisor && mounted) {
          const recipe = options.lifecycleActions?.[mounted[1]];
          if (recipe?.kind !== "recipe" || parsed.model !== recipe.readiness.expectedModel)
            throw new NodeAdmissionError(400, "NODE_TARGET", "Il modello richiesto non corrisponde al motore selezionato.");
        }
        const configured = !mount && typeof parsed.model === "string" && options.modelUpstreams && Object.hasOwn(options.modelUpstreams, parsed.model) ? options.modelUpstreams[parsed.model] : void 0;
        if (configured) {
          selected = endpoint(configured.upstream);
          resources = configured.resources ?? resources;
          secret = upstreamKey(configured);
          if (configured.secretEnv && !secret) throw new NodeAdmissionError(503, "NODE_CONFIG", "Credenziale del motore configurato non disponibile.");
        }
        const cudaTarget = cudaGuard?.model(selected, parsed.model);
        if (cuda && !cudaTarget) throw new NodeAdmissionError(400, "NODE_TARGET", "Il modello richiesto non corrisponde al motore CUDA selezionato.");
        const result = admission.begin({
          id: attempt,
          requestDigest: hash(selected.href + "\n" + route + "\n" + payload.toString("utf8")),
          kind: /\/embed(?:dings)?$/.test(route) ? "embedding" : "inference",
          resources,
          expectedGeneration: generation(req, options.admission?.requireGeneration === true)
        });
        if (result.duplicate) {
          fail(409, "NODE_JOB_EXISTS", "Operazione gi\xE0 registrata: consulta la ricevuta; nessun reinvio.", { job: result.job });
          return;
        }
        job = result.job;
        active2.set(job.id, controller);
        if (cuda) await cuda.authorize(job, "inference", signal, cudaTarget?.expected);
        if (supervisor && mounted) {
          await supervisor.authorize(job, mounted[1], signal);
          await assertIdleEngine(mounted[1], selected, secret, signal);
          signal.throwIfAborted();
          admission.assertRunning(job);
        }
        if (job.kind === "inference" && mount && typeof req.headers["x-yed1z-job-id"] === "string") {
          const engine = selected, credential = secret;
          const exclusive = admission.snapshot().resources.some((r) => job.resources.includes(r.id) && r.capacity === 1);
          let reading, sampledAt = 0;
          monitors.set(job.id, { job, sample: () => {
            if (exclusive && (!reading || Date.now() - sampledAt >= 1e3)) {
              sampledAt = Date.now();
              reading = generatedTokens(engine, credential, signal);
            }
            return reading ?? Promise.resolve(void 0);
          } });
        }
        res.setHeader("X-Yed1z-Job-Id", job.id);
        res.setHeader("X-Yed1z-Node-Generation", admission.generation);
      }
      beforeDispatch = false;
      drainInference = !!job;
      const url2 = new URL(selected);
      url2.pathname = selected.pathname.replace(/\/(?:v1|api)\/?$/, "").replace(/\/$/, "") + route;
      const response = await pinnedFetch(url2, {
        method: req.method,
        signal,
        headers: { "content-type": "application/json", ...secret ? { authorization: "Bearer " + secret } : {} },
        ...req.method === "POST" ? { body: payload.toString("utf8") } : {}
      });
      if (readCounters) {
        if (!response.ok) {
          await response.body?.cancel();
          fail(response.status, "NODE_METRICS", "Metriche motore non disponibili.");
          return;
        }
        const counts = speculativeCounts(await readBoundedText(response, signal, 128 * 1024));
        if (!counts) {
          res.writeHead(204, { "Cache-Control": "no-store" });
          res.end();
          return;
        }
        res.writeHead(200, { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" });
        res.end("llamacpp:spec_decode_num_accepted_tokens_total " + counts.accepted + "\nllamacpp:spec_decode_num_draft_tokens_total " + counts.drafted + "\n");
        return;
      }
      const headers = { "Cache-Control": "no-store" };
      for (const name of [
        "content-type",
        "retry-after",
        "x-ratelimit-remaining-requests",
        "ratelimit-remaining",
        "x-ratelimit-remaining-tokens",
        "x-ratelimit-remaining-project-tokens",
        "x-ratelimit-reset-requests",
        "x-ratelimit-reset-tokens",
        "x-ratelimit-reset-project-tokens"
      ]) {
        const value2 = response.headers.get(name);
        if (value2 !== null) headers[name] = value2;
      }
      if (!res.destroyed) res.writeHead(response.status, headers);
      if (response.body) {
        const stream = Readable2.fromWeb(response.body);
        if (job) {
          const current = job;
          await pipeline(stream, completionObserver(route, response.headers.get("content-type") ?? "", response.status, (terminal, resultDigest) => {
            admission.settle(current.id, terminal ? response.ok ? "completed" : "failed" : "uncertain", { resultDigest, httpStatus: response.status, ...!terminal ? { reason: "Risposta senza conferma terminale del protocollo; verificare il motore prima di liberare la risorsa." } : {} });
            inferenceConfirmed = terminal;
            if (terminal && res.destroyed) controller.abort();
          }), inferenceOutput(res), { signal });
        } else await pipeline(stream, res, { signal });
      } else {
        if (job) admission.settle(job.id, response.status >= 400 && response.status < 500 ? "failed" : "uncertain", { httpStatus: response.status, reason: "Risposta priva di esito verificabile del motore." });
        if (!res.destroyed) res.end();
      }
    } catch (error) {
      if (job) {
        try {
          if (beforeDispatch) admission.settle(job.id, "failed", {
            httpStatus: error instanceof NodeAdmissionError ? error.status : 503,
            reason: error instanceof NodeAdmissionError ? error.message : "Interruzione prima dell\u2019invio al motore."
          });
          else admission.settle(job.id, "uncertain", { reason: "Connessione interrotta o timeout dopo ammissione: terminazione del motore non confermata." });
        } catch {
          beforeDispatch = false;
        }
      }
      if (!res.headersSent && !res.destroyed) {
        if (error instanceof NodeAdmissionError) {
          const refused = beforeDispatch && attempt && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(attempt);
          if (refused && error.code === "NODE_BUSY") res.setHeader("X-Yed1z-Not-Dispatched", attempt);
          fail(error.status, error.code, error.message, refused ? { admitted: false, operationId: attempt } : void 0);
        } else if (error instanceof SyntaxError) fail(400, "NODE_BODY", "JSON non valido.");
        else fail(502, "NODE_UPSTREAM", "Motore del nodo irraggiungibile o risposta interrotta.");
      } else if (!res.destroyed) res.destroy();
    } finally {
      if (slot) incoming--;
      if (job) {
        monitors.delete(job.id);
        active2.delete(job.id);
        native?.revoke(job);
      }
    }
  });
  if (protectedNode) {
    server.requestTimeout = 15e3;
    server.headersTimeout = 1e4;
    server.maxConnections = 128;
    server.once("listening", () => {
      supervisor?.start();
      const stop = options.lifecycleActions?.stop;
      if (cuda && native && stop?.kind === "stop") cuda.start(native, stop.spec);
    });
  }
  server.on("close", () => {
    supervisor?.close();
    cuda?.close();
    for (const controller of active2.values()) controller.abort();
    admission.close();
  });
  if (native) {
    server.once("listening", () => native.server.listen(options.nativeAdmission.port, "127.0.0.1"));
    native.server.once("error", () => {
      server.close();
      server.closeAllConnections();
    });
    server.once("close", () => {
      native.server.close();
      native.server.closeAllConnections();
    });
  }
  return Object.assign(server, { admission });
}
if (process.argv[1] && existsSync2(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync3(process.argv[1])).href) {
  const bind = process.env.YED1Z_NODE_BIND || "127.0.0.1", port = Number(process.env.YED1Z_NODE_PORT ?? 8181);
  const config = process.env.YED1Z_NODE_CONFIG ? JSON.parse(readFileSync3(process.env.YED1Z_NODE_CONFIG, "utf8")) : {};
  if (process.env.YED1Z_REQUIRE_PRESSURE_GUARD && config.pressureGuard?.profile !== process.env.YED1Z_REQUIRE_PRESSURE_GUARD)
    throw new Error("Profilo di protezione del nodo mancante o incompatibile.");
  const server = createNodeBridge({
    ...config,
    upstream: process.env.YED1Z_NODE_UPSTREAM ?? config.upstream ?? "http://127.0.0.1:8080/v1",
    kind: process.env.YED1Z_NODE_KIND ?? config.kind ?? "openai",
    token: process.env.YED1Z_NODE_TOKEN ?? "",
    adminToken: process.env.YED1Z_NODE_ADMIN_TOKEN,
    upstreamToken: process.env.YED1Z_ENGINE_TOKEN,
    admission: { ...config.admission, statePath: process.env.YED1Z_NODE_STATE ?? config.admission?.statePath ?? path3.join(homedir(), ".local", "state", "yed1z-node", "admission.sqlite") }
  });
  server.listen(port, bind, () => process.stdout.write("Adapter di inferenza con ammissione persistente in ascolto su " + bind + ":" + port + "\n"));
  const stop = () => {
    server.close();
    server.closeAllConnections();
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}
export {
  createNodeBridge
};
