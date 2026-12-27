var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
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

// src/adapters/local-telemetry.ts
var local_telemetry_exports = {};
__export(local_telemetry_exports, {
  collectLocalTelemetry: () => collectLocalTelemetry,
  gpuSysfs: () => gpuSysfs,
  readHwmon: () => readHwmon
});
import { readFile as readFile2, readdir as readdir2, statfs } from "node:fs/promises";
import { hostname, totalmem, freemem, networkInterfaces } from "node:os";
import { join } from "node:path";
import { execFile as execFile2 } from "node:child_process";
import { promisify as promisify2 } from "node:util";
async function value(file, divisor = 1) {
  try {
    return numeric(await readFile2(file, "utf8"), divisor);
  } catch {
    return;
  }
}
async function dirs(root) {
  try {
    return await readdir2(root);
  } catch {
    return [];
  }
}
async function cpuCounters() {
  try {
    const fields2 = (await readFile2("/proc/stat", "utf8")).split("\n")[0].trim().split(/\s+/).slice(1).map(Number);
    if (fields2.length < 8 || fields2.some((n) => !Number.isFinite(n))) return;
    return { total: fields2.slice(0, 8).reduce((a, b) => a + b, 0), idle: fields2[3] + fields2[4] };
  } catch {
    return;
  }
}
async function gpuSysfs(drmRoot = "/sys/class/drm") {
  const result2 = [];
  for (const name of (await dirs(drmRoot)).filter((name2) => /^card\d+$/.test(name2)).slice(0, 16)) {
    const root = join(drmRoot, name, "device");
    let vendor = "";
    try {
      vendor = (await readFile2(join(root, "vendor"), "utf8")).trim();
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
        if ((await readFile2(join(hwmon, label), "utf8").catch(() => "")).trim().toLowerCase() === "sclk")
          clockMHz = await value(join(hwmon, label.replace("_label", "_input")), 1e6);
        if (clockMHz !== void 0) break;
      }
    }
    if (clockMHz === void 0) {
      const table = await readFile2(join(root, "pp_dpm_sclk"), "utf8").catch(() => "");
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
    const root = join(hwmonRoot, directory);
    const sensor = (await readFile2(join(root, "name"), "utf8").catch(() => "")).trim();
    if (!sensor) continue;
    const files = await dirs(root);
    if (sensor === "nvme" || ["coretemp", "k10temp", "zenpower", "cpu_thermal"].includes(sensor)) {
      for (const input of files.filter((f) => /^temp\d+_input$/.test(f)).slice(0, 32)) {
        if (sensor === "nvme") {
          const label = await readFile2(join(root, input.replace("_input", "_label")), "utf8").catch(() => "");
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
  const result2 = await exec("nvidia-smi", ["--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total,power.draw,clocks.current.sm,fan.speed", "--format=csv,noheader,nounits"], { timeout: 2500, maxBuffer: 64 * 1024, signal, env: { PATH: "/usr/local/bin:/usr/bin:/bin" } });
  return result2.stdout.trim().split("\n").filter(Boolean).slice(0, 16).flatMap((line) => {
    const row = line.split(",").map((p) => p.trim());
    if (row.length !== 8) return [];
    const [name, ...fields2] = row;
    const values = fields2.map((x) => numeric(x));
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
    const root = join("/sys/class/net", name), result2 = { name };
    const observedAddresses = [...new Set((addresses[name] ?? []).map((row) => row.cidr ?? row.address).filter(Boolean))];
    if (observedAddresses.length) result2.addresses = observedAddresses.slice(0, 32);
    let state = "";
    try {
      state = (await readFile2(join(root, "operstate"), "utf8")).trim();
    } catch {
    }
    if (state === "up") result2.up = true;
    else if (["down", "notpresent", "lowerlayerdown", "dormant"].includes(state)) result2.up = false;
    else {
      const carrier = await value(join(root, "carrier"));
      if (carrier === 0 || carrier === 1) result2.up = carrier === 1;
    }
    try {
      const mac = (await readFile2(join(root, "address"), "utf8")).trim();
      if (/^(?:[a-f0-9]{2}:){5}[a-f0-9]{2}$/i.test(mac)) result2.mac = mac;
    } catch {
    }
    const [speed, rx, tx, rxErrors, txErrors] = await Promise.all([
      value(join(root, "speed")),
      value(join(root, "statistics", "rx_bytes")),
      value(join(root, "statistics", "tx_bytes")),
      value(join(root, "statistics", "rx_errors")),
      value(join(root, "statistics", "tx_errors"))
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
  const totalBytes = totalmem(), freeBytes = freemem();
  const result2 = { schema: "yed1z.telemetry.v1", hostname: hostname(), observedAt: (/* @__PURE__ */ new Date()).toISOString(), cpu: {}, memory: { totalBytes, usedBytes: Math.max(0, totalBytes - freeBytes) }, gpus: [], errors: [] };
  try {
    const info = await readFile2("/proc/meminfo", "utf8");
    const total = /^MemTotal:\s+(\d+)\s+kB$/m.exec(info), available2 = /^MemAvailable:\s+(\d+)\s+kB$/m.exec(info);
    if (total && available2) result2.memory = { totalBytes: Number(total[1]) * 1024, usedBytes: Math.max(0, Number(total[1]) - Number(available2[1])) * 1024 };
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
    const info = await statfs("/");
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
var exec, numeric;
var init_local_telemetry = __esm({
  "src/adapters/local-telemetry.ts"() {
    "use strict";
    exec = promisify2(execFile2);
    numeric = (value2, divisor = 1) => {
      const n = Number(value2.trim());
      return value2.trim() && Number.isFinite(n) && n >= 0 ? n / divisor : void 0;
    };
  }
});

// src/execution/server-command.ts
import path6 from "node:path";
import { homedir as homedir2 } from "node:os";
import { constants as constants4 } from "node:fs";
import { access as access2, lstat as lstat6, realpath as realpath5 } from "node:fs/promises";
import { randomUUID as randomUUID4 } from "node:crypto";

// src/util.ts
import { createHash, randomUUID } from "node:crypto";
var now = () => (/* @__PURE__ */ new Date()).toISOString();
var hash = (text) => createHash("sha256").update(text).digest("hex");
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

// src/execution/process-limit.ts
var MAX_PROCESS_MS = 25 * 6e4;
var program = (value2) => value2.split(/[\\/]/u).at(-1).toLowerCase().replace(/\.(?:cmd|exe)$/u, "");
function nodeTests(args) {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--test") return true;
    if (["--require", "-r", "--loader", "--import", "--conditions", "--test-concurrency"].includes(arg)) i++;
    else if (!/^--[\w-]+(?:=.+)?$/u.test(arg) || /^--(?:eval|print|check)(?:=|$)/u.test(arg)) return false;
  }
  return false;
}
function boundedCheck(bin, args) {
  if (args.some((arg) => arg === "-w" || /^--watch(?:All|[-=]|$)|:watch(?:$|:)/iu.test(arg))) return false;
  const [first, second] = args;
  const script = ["npm", "pnpm", "yarn", "bun"].includes(bin) && (first === "run" || first === "run-script") ? second : first;
  return ["npm", "pnpm", "yarn", "bun", "deno", "cargo", "go", "dotnet", "make", "gradle", "gradlew", "mvn"].includes(bin) && /^(?:test|tests|build|check|verify|typecheck|lint)(?:$|:)/u.test(script ?? "") || bin === "node" && nodeTests(args) || /^python(?:3(?:\.\d+)?)?$/u.test(bin) && first === "-m" && (second === "pytest" || second === "unittest") || ["pytest", "jest", "tsc"].includes(bin) || bin === "vitest" && first === "run";
}
function scriptArgument(bin, args) {
  if (["bash", "sh", "dash", "zsh"].includes(bin) && args.length === 2 && ["-c", "-lc"].includes(args[0])) return args[1];
  if (bin === "cmd" && args.length === 2 && args[0].toLowerCase() === "/c") return args[1];
  if (["powershell", "pwsh"].includes(bin) && /^-(?:Command|c)$/iu.test(args.at(-2) ?? "") && args.slice(0, -2).every((arg) => /^-(?:NoProfile|NonInteractive)$/iu.test(arg))) return args.at(-1);
}
function logOutput(command) {
  return /^(?:tail|head)(?:\s+(?:-n\s*)?-?\d+)?(?:\s+[\w./][\w./-]*)?$/u.test(command) || /^tee(?:\s+-a)?\s+[\w./][\w./-]*$/u.test(command) || /^echo\s+["']?(?:\w+=)?\$\?["']?$/u.test(command);
}
function shellCheck(bin, args) {
  const script = scriptArgument(bin, args);
  if (!script || /[\r\n]/u.test(script)) return false;
  const [head, ...rest] = script.trim().replace(/^cd\s+(?:[\w./-]+|'[\w. /-]+'|"[\w. /-]+")\s*&&\s*/u, "").split(/[;|]/u);
  if (!rest.every((part) => logOutput(part.trim()))) return false;
  const line = head.replace(/(?:^|\s)(?:2>&1|[12]?>>?\s*[\w./-]+)/gu, " ").trim();
  if (!/^[\w.\/*:@=,+ \t-]+$/u.test(line)) return false;
  const [exe, ...argv] = line.split(/[ \t]+/u);
  return boundedCheck(program(exe), argv);
}
function processTimeout(op) {
  if (op.timeoutMs !== void 0) return op.timeoutMs;
  const bin = program(op.executable);
  return boundedCheck(bin, op.args) || shellCheck(bin, op.args) ? MAX_PROCESS_MS : 9e4;
}

// src/execution/controlled-command.ts
import path5 from "node:path";
import { homedir, tmpdir } from "node:os";
import { randomUUID as randomUUID3 } from "node:crypto";
import { constants as constants3 } from "node:fs";
import { access, lstat as lstat5, mkdtemp as mkdtemp2, open as open3, opendir as opendir3, realpath as realpath4, rm as rm2, writeFile as writeFile2 } from "node:fs/promises";

// src/execution/process.ts
import { spawn } from "node:child_process";
import { createHash as createHash2 } from "node:crypto";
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
    let output2 = "", size = 0, timedOut = false, cancelled = false, stopping = false;
    const digest3 = createHash2("sha256");
    const append = (chunk) => {
      size += chunk.length;
      digest3.update(chunk);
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
      } catch (error2) {
        gate.end();
        cleanup();
        stop();
        reject(error2);
      }
    });
    child.stdio[3]?.on("error", () => {
    });
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.stdin.on("error", () => {
    });
    child.on("error", (error2) => {
      cleanup();
      reject(error2);
    });
    child.on("close", (code, signal) => {
      cleanup();
      try {
        if (options.onProcess && child.pid) options.onProcess({ pid: child.pid, state: "closed" });
      } catch (error2) {
        reject(error2);
        return;
      }
      resolve({
        ok: code === 0 && !timedOut && !cancelled,
        output: output2,
        exitCode: code,
        signal,
        timedOut,
        cancelled,
        truncated: size > MAX_OUTPUT,
        outputSha256: digest3.digest("hex"),
        startedAt,
        finishedAt: (/* @__PURE__ */ new Date()).toISOString()
      });
    });
    child.stdin.end(options.input ?? "");
    if (options.signal.aborted) onAbort();
  });
}

// src/execution/dependency-links.ts
import { constants } from "node:fs";
import { lstat, mkdtemp, open, readlink, rm, writeFile } from "node:fs/promises";
import path from "node:path";
var maxFile = 16 * 1024 * 1024;
var maxCopies = 128 * 1024 * 1024;
var same = (a, b) => b.isFile() && a.dev === b.dev && a.ino === b.ino && a.nlink === b.nlink && a.ctimeMs === b.ctimeMs && a.size === b.size;
var DependencyLinks = class {
  groups = /* @__PURE__ */ new Map();
  stage;
  remaining = maxCopies;
  collect(relative, file) {
    const parts = relative.split("/");
    const index = parts.findIndex((name) => name === "node_modules" || name === "vendor");
    if (index < 0 || index === parts.length - 1) return false;
    const project = parts.slice(0, index).join("/");
    const key = JSON.stringify([project, file.dev, file.ino]);
    const group = this.groups.get(key) ?? { file, paths: [] };
    group.paths.push(relative);
    this.groups.set(key, group);
    return true;
  }
  /** Only after approval. Verify each distinct directory entry and read
   * from the pinned file. Bubblewrap only sees a private read-only copy,
   * never an untrusted source pathname or the shared inode itself. */
  async copy(root, group, index, signal) {
    const { file, paths } = group;
    const names = /* @__PURE__ */ new Set();
    for (const relative of paths) {
      signal.throwIfAborted();
      const directory = path.dirname(path.join(root, relative)), name = path.basename(relative);
      const parent = await open(directory, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
      try {
        const stats = await parent.stat(), pinned = "/proc/self/fd/" + parent.fd;
        if (!Number.isSafeInteger(stats.ino) || await readlink(pinned) !== directory || !same(file, await lstat(path.join(pinned, name)))) return;
        names.add(JSON.stringify([stats.dev, stats.ino, name]));
      } finally {
        await parent.close();
      }
    }
    if (names.size !== file.nlink) return;
    const source2 = path.join(root, paths[0]);
    const handle = await open(source2, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      if (!same(file, await handle.stat()) || await readlink("/proc/self/fd/" + handle.fd) !== source2) return;
      const bytes = Buffer.alloc(file.size);
      for (let at = 0; at < bytes.length; ) {
        signal.throwIfAborted();
        const { bytesRead } = await handle.read(bytes, at, bytes.length - at, at);
        if (!bytesRead) return;
        at += bytesRead;
      }
      if (!same(file, await handle.stat()) || await readlink("/proc/self/fd/" + handle.fd) !== source2) return;
      this.stage ??= await mkdtemp("/tmp/yed1z-deps-");
      const snapshot2 = path.join(this.stage, String(index));
      await writeFile(snapshot2, bytes, { flag: "wx", mode: file.mode & 64 ? 320 : 256, signal });
      return snapshot2;
    } finally {
      await handle.close();
    }
  }
  async mount(root, signal, approved, bind) {
    let readOnly = 0, masked = 0, index = 0;
    for (const group of this.groups.values()) {
      signal.throwIfAborted();
      const { file, paths } = group;
      let source2;
      if (file.nlink === paths.length && Number.isSafeInteger(file.ino) && file.size <= Math.min(maxFile, this.remaining) && paths.some((p) => p.split("/").includes("node_modules")) && root !== "/" && root !== "/tmp") {
        this.remaining -= file.size;
        source2 = approved ? await this.copy(root, group, index++, signal).catch(() => {
          signal.throwIfAborted();
          return void 0;
        }) : "/tmp/yed1z-deps-XXXXXX/100000";
      }
      if (source2) readOnly += paths.length;
      else masked += paths.length;
      for (const relative of paths) bind(source2 ?? "/dev/null", relative);
    }
    return readOnly || masked ? { readOnly, masked } : void 0;
  }
  async dispose() {
    if (this.stage) await rm(this.stage, { recursive: true, force: true });
  }
};

// src/execution/process-resources.ts
import { randomUUID as randomUUID2 } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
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
  const unit = "yed1z-command-" + randomUUID2() + ".scope", seconds = Math.ceil(timeoutMs / 1e3) + 5;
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
async function systemctl(args) {
  const { stdout } = await promisify(execFile)("/usr/bin/systemctl", ["--user", ...args], {
    env: { PATH: "/usr/bin:/bin", XDG_RUNTIME_DIR: "/run/user/" + process.getuid() },
    timeout: 3e3,
    maxBuffer: 16e3
  });
  return stdout.trim();
}
async function stopProcessScope(unit) {
  if (!/^yed1z-command-[a-f0-9-]+\.scope$/u.test(unit)) throw new Error("Invalid command scope.");
  await systemctl(["stop", unit]).catch(() => {
  });
  return await systemctl(["show", unit, "--property=ActiveState", "--value"]).catch(() => void 0) === "inactive";
}
async function noLiveCommandScopes() {
  if (process.platform !== "linux") return false;
  return await systemctl(["list-units", "--all", "--plain", "--no-legend", "--no-pager", "yed1z-command-*.scope"]).catch(() => void 0) === "";
}

// src/execution/workspace.ts
import path2 from "node:path";

// src/output-file.ts
var MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
var MAX_DELIVERY_BYTES = 16 * 1024 * 1024;

// src/execution/workspace.ts
import { constants as constants2 } from "node:fs";
import { createHash as createHash3 } from "node:crypto";
import { lstat as lstat2, mkdir, open as open2, readdir, readlink as readlink2, realpath } from "node:fs/promises";
var MAX_FILE_BYTES = 5e5;
var WORKTREE_DIRECTORY = "yed1z-worktrees";
var WORKBENCH_TRASH = ".yed1z-trash";
var EXCLUDED = /* @__PURE__ */ new Set([".git", "node_modules", ".venv", "venv", ".next", "dist", "build", ".ssh", ".aws", ".azure", ".gnupg", ".cloudflared", ".codex", WORKBENCH_TRASH, WORKTREE_DIRECTORY]);
var sha256 = (value2) => createHash3("sha256").update(value2).digest("hex");
function protectedPath(relative) {
  return relative.split(/[\\/]/).some((part) => EXCLUDED.has(part) || /^\.env(?:\.|$)/i.test(part) && !/^\.env\.(?:example|sample|template)$/i.test(part) || /^api_keys\.json(?:\.|$)/i.test(part) && !/^api_keys\.json\.(?:example|sample|template)$/i.test(part) || /^(?:id_rsa|id_ed25519|credentials|auth\.json|secrets?\.(?:json|ya?ml|toml))$/i.test(part) || /\.(?:pem|p12|pfx|key)$/i.test(part));
}
function relativePath(value2, label = "path") {
  return checkedPath(value2, label, true);
}
function checkedPath(value2, label, excludeProtected) {
  if (typeof value2 !== "string" || !value2 || value2.length > 4096 || value2.includes("\0") || path2.isAbsolute(value2) || value2.includes("\\") || value2.split("/").includes("..") || excludeProtected && protectedPath(value2)) {
    throw new Error(`Invalid ${label}: it must stay inside the configured workspace and cannot include protected credentials.`);
  }
  return value2;
}
async function workspaceRoot(configuredRoot, workspace = ".") {
  if (!path2.isAbsolute(configuredRoot)) throw new Error("The operator must configure an absolute workspace root.");
  const root = await realpath(configuredRoot), target = path2.resolve(root, workspace);
  if (/(?:^|\/)\.git\/yed1z-worktrees\/run_[a-f0-9]{32}$/u.test(workspace)) {
    if (path2.isAbsolute(workspace) || workspace.includes("\\") || workspace.split("/").includes("..") || !target.startsWith(root.endsWith(path2.sep) ? root : root + path2.sep)) throw new Error("Managed worktree is outside the configured root.");
    if (await realpath(target) !== target) throw new Error("Managed worktree must not use a symlink.");
  } else {
    relativePath(workspace, "workspace");
    const check3 = new Workspace(root, new AbortController().signal);
    await check3.resolve(workspace);
  }
  if (!(await lstat2(target)).isDirectory()) throw new Error("Configured workspace is not a directory.");
  return target;
}
var WorkspaceReader = class {
  root;
  signal;
  previewAllowed;
  constructor(root, signal, previewAllowed) {
    this.root = root;
    this.signal = signal;
    this.previewAllowed = previewAllowed;
  }
  async resolve(relative, missing = false) {
    this.signal.throwIfAborted();
    checkedPath(relative, "path", !this.previewAllowed);
    const root = await realpath(this.root), target = path2.resolve(root, relative);
    if (target !== root && !target.startsWith(root.endsWith(path2.sep) ? root : root + path2.sep)) throw new Error("Path escapes the workspace.");
    let cursor = root;
    for (const part of path2.relative(root, target).split(path2.sep).filter(Boolean)) {
      cursor = path2.join(cursor, part);
      try {
        if ((await lstat2(cursor)).isSymbolicLink()) throw new Error("Symlinks are not allowed in workspace tools.");
      } catch (error2) {
        if (missing && error2.code === "ENOENT") break;
        throw error2;
      }
    }
    return target;
  }
  async readOutput(relative) {
    return this.readBytes(relative, MAX_OUTPUT_BYTES, "8 MiB");
  }
  // Every read pins the file and verifies identity again before publishing
  // any bytes. Consumers of the scratch buffer must copy what they retain.
  async scan(relative, maximum, limit, accept) {
    if (this.previewAllowed && !this.previewAllowed(relative)) throw new Error("Invalid preview path.");
    const target = await this.resolve(relative);
    const handle = await open2(target, constants2.O_RDONLY | constants2.O_NONBLOCK | (constants2.O_NOFOLLOW ?? 0));
    try {
      const stat2 = await handle.stat();
      if (!stat2.isFile() || stat2.nlink !== 1) throw new Error("Expected a regular file. External or hard-linked files (hard links) are not allowed.");
      if (stat2.size > maximum) throw new Error(`Expected a regular file up to ${limit}.` + (maximum === MAX_FILE_BYTES ? " Use startLine and endLine for large text logs up to 32 MiB." : ""));
      const bytes = Buffer.allocUnsafe(Math.min(64 * 1024, stat2.size));
      let offset = 0;
      while (offset < stat2.size) {
        this.signal.throwIfAborted();
        const { bytesRead } = await handle.read(bytes, 0, Math.min(stat2.size - offset, bytes.length), offset);
        if (!bytesRead) throw new Error("File changed during delivery.");
        accept(bytes.subarray(0, bytesRead), offset, stat2.size);
        offset += bytesRead;
      }
      this.signal.throwIfAborted();
      const after = await lstat2(await this.resolve(relative));
      if (after.dev !== stat2.dev || after.ino !== stat2.ino || after.size !== stat2.size || after.ctimeMs !== stat2.ctimeMs || after.nlink !== 1) throw new Error("File changed during delivery.");
    } finally {
      await handle.close();
    }
  }
  async readBytes(relative, maximum, limit) {
    let output2;
    await this.scan(relative, maximum, limit, (part, offset, size) => {
      output2 ??= Buffer.alloc(size);
      part.copy(output2, offset);
    });
    return output2 ?? Buffer.alloc(0);
  }
  /** Streaming text consumers must keep data local until validation finishes. */
  async scanText(relative, explicit, append) {
    const digest3 = createHash3("sha256");
    const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
    const decode = (part) => {
      try {
        return decoder.decode(part, { stream: !!part });
      } catch {
        throw new Error("Workspace text must be valid UTF-8.");
      }
    };
    await this.scan(relative, explicit ? 32 * 1024 * 1024 : MAX_FILE_BYTES, explicit ? "32 MiB" : "500 KB", (part) => {
      if (part.includes(0)) throw new Error("Binary files are not text context.");
      digest3.update(part);
      append(decode(part));
    });
    append(decode());
    return digest3.digest("hex");
  }
  /** An explicit line window may address large logs. The hash and total
   * refer to the complete file, but only the bounded selection is retained. */
  async readLines(relative, start, end, explicit) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start || end - start > 2e3)
      throw new Error("Invalid bounded line range.");
    const limit = 96e3;
    let line = 1, selected = start === 1 ? "1: " : "";
    const append = (text) => {
      let cursor = 0;
      while (cursor < text.length) {
        const next = text.indexOf("\n", cursor);
        if (line >= start && line <= end && selected.length <= limit)
          selected += text.slice(cursor, Math.min(next < 0 ? text.length : next, cursor + limit + 1 - selected.length));
        if (next < 0) break;
        cursor = next + 1;
        line++;
        if (line >= start && line <= end && selected.length <= limit) selected += (line === start ? "" : "\n") + line + ": ";
      }
    };
    const hash2 = await this.scanText(relative, explicit, append);
    const data = { sha256: hash2, totalLines: line, firstLine: start, lastLine: Math.min(line, end), completeLines: start <= line && selected.length <= limit };
    const cut = /[\uD800-\uDBFF]/u.test(selected[limit - 1] ?? "") ? limit - 1 : limit;
    return { data, text: selected.slice(0, cut) };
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
};
var Workspace = class extends WorkspaceReader {
  constructor(root, signal) {
    super(root, signal);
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
      for (const entry of (await readdir(folder, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
        if (files.length >= 500) {
          truncated = true;
          break;
        }
        const absolute = path2.join(folder, entry.name), relative = path2.relative(this.root, absolute).split(path2.sep).join("/");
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
    } catch (error2) {
      if (error2.code !== "ENOENT") throw error2;
    }
    if (before !== expectedBefore) throw new Error("File changed during approval. Read it again before writing.");
    await mkdir(path2.dirname(target), { recursive: true });
    await this.resolve(relative, true);
    const flags = constants2.O_RDWR | (constants2.O_NOFOLLOW ?? 0) | (before === void 0 ? constants2.O_CREAT | constants2.O_EXCL : 0);
    const handle = await open2(target, flags, 384);
    try {
      const stat2 = await handle.stat();
      if (!stat2.isFile() || stat2.nlink > 1) throw new Error("Writing non-regular or hard-linked files is not allowed.");
      if (before !== void 0 && (stat2.size > MAX_FILE_BYTES || await handle.readFile("utf8") !== before)) throw new Error("File changed before the write.");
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
async function workspaceDigest(workspace, files, options = {}) {
  const exclude = options.exclude ?? protectedPath;
  const manifest = createHash3("sha256");
  let entries2 = 0;
  let bytes = 0;
  const scratch = Buffer.allocUnsafe(128 * 1024);
  async function visit(directory, depth) {
    workspace.signal.throwIfAborted();
    if (depth > 64) throw new Error("Workspace exceeds the verification snapshot depth limit.");
    await workspace.resolve(path2.relative(workspace.root, directory).split(path2.sep).join("/") || ".");
    const children = (await readdir(directory)).sort();
    for (const name of children) {
      const absolute = path2.join(directory, name);
      const relative = path2.relative(workspace.root, absolute).split(path2.sep).join("/");
      if (exclude(relative)) continue;
      workspace.signal.throwIfAborted();
      if (++entries2 > 3e4) throw new Error("Workspace exceeds the verification snapshot entry limit.");
      const info = await lstat2(absolute);
      if (info.isDirectory()) {
        manifest.update(JSON.stringify(["directory", relative, info.mode & 511]));
        await visit(absolute, depth + 1);
        continue;
      }
      if (info.isSymbolicLink()) {
        manifest.update(JSON.stringify(["symlink", relative, await readlink2(absolute)]));
        continue;
      }
      if (!info.isFile()) throw new Error("Workspace contains an unsupported entry for a verification snapshot.");
      bytes += info.size;
      if (bytes > 512 * 1024 * 1024) throw new Error("Workspace exceeds the verification snapshot byte limit.");
      const file = await open2(absolute, constants2.O_RDONLY | (constants2.O_NOFOLLOW ?? 0));
      try {
        const opened = await file.stat();
        if (!opened.isFile() || opened.ino !== info.ino || opened.dev !== info.dev) throw new Error("Workspace entry changed during verification.");
        const content = createHash3("sha256");
        const preview = opened.nlink === 1 && options.canRememberText?.(relative, info.size) ? Buffer.alloc(info.size) : void 0;
        const buffer = preview ?? scratch;
        let offset = 0;
        while (offset < info.size) {
          workspace.signal.throwIfAborted();
          const start = preview ? offset : 0;
          const { bytesRead } = await file.read(buffer, start, Math.min(scratch.length, info.size - offset), offset);
          if (!bytesRead) throw new Error("Workspace file changed while reading the verification snapshot.");
          content.update(buffer.subarray(start, start + bytesRead));
          offset += bytesRead;
        }
        const after = await lstat2(absolute);
        workspace.signal.throwIfAborted();
        if (after.dev !== info.dev || after.ino !== info.ino || after.size !== info.size || after.mtimeMs !== info.mtimeMs || after.ctimeMs !== info.ctimeMs || after.mode !== info.mode) {
          throw new Error("Workspace changed while creating the verification snapshot. Retry the check.");
        }
        const digest3 = content.digest("hex");
        files?.set(relative, digest3);
        if (preview) options.rememberText?.(relative, preview);
        manifest.update(JSON.stringify(["file", relative, info.mode & 511, digest3]));
      } finally {
        await file.close();
      }
    }
  }
  await visit(workspace.root, 0);
  workspace.signal.throwIfAborted();
  return manifest.digest("hex");
}

// src/execution/workbench-protection.ts
function workbenchProtectedPath(value2) {
  return protectedPath(value2.toLowerCase()) || value2.split(/[\\/]/u).some((part) => [".local", ".config", ".cache", ".gemini", ".antigravity", ".vscode-server", ".npm", ".docker", ".kube", ".copilot", ".claude", ".codeium", ".cursor", ".cursor-server", ".continue", ".aws", ".azure"].includes(part.toLowerCase()) || /^\.(?:antigravity|vscode-server|cursor|windsurf)(?:[-].*)?$/iu.test(part) || /^(?:\.netrc|\.npmrc|\.pypirc|\.git-credentials|\.bash_history|\.zsh_history|\.python_history|master\.key|control\.sqlite(?:-wal|-shm)?)$/iu.test(part));
}
function directoryIdentity(entry) {
  return sha256(JSON.stringify([entry.dev, entry.ino, entry.birthtimeMs]));
}
var outputAndDependencyFolders = /* @__PURE__ */ new Set(["build", "dist", ".next", "node_modules", "venv", ".venv"]);
function adminPreviewAllowed(relative) {
  const parts = relative.toLowerCase().split(/[\\/]/u).filter((part) => part && part !== ".");
  return parts.length > 0 && parts.every((name, i) => i < parts.length - 1 && outputAndDependencyFolders.has(name) || !workbenchProtectedPath(name));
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
function canonicalBase64Bytes(content, limit) {
  if (!content || content.length > Math.ceil(limit / 3) * 4 || content.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) return;
  const bytes = content.length / 4 * 3 - (content.endsWith("==") ? 2 : content.endsWith("=") ? 1 : 0);
  if (bytes > limit || btoa(atob(content.slice(-4))) !== content.slice(-4)) return;
  return bytes;
}
function rasterBytes(content, mime, limit = MAX_BINARY_ATTACHMENT_BYTES) {
  const bytes = canonicalBase64Bytes(content, limit);
  if (!bytes) return;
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

// src/shared/explorer-image.ts
var formats = {
  png: "image/png",
  apng: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  jfif: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  ico: "image/x-icon",
  avif: "image/avif"
};
function explorerImageMime(path23) {
  const ext = attachmentExtension(path23);
  return Object.hasOwn(formats, ext) ? formats[ext] : void 0;
}
var MAX_PREVIEW_BYTES = 8 * 1024 * 1024;
function explorerImageBytes(content, mime) {
  if (!["image/bmp", "image/x-icon", "image/avif"].includes(mime))
    return rasterBytes(content, mime, MAX_PREVIEW_BYTES);
  const bytes = canonicalBase64Bytes(content, MAX_PREVIEW_BYTES);
  if (!bytes || bytes < 20) return;
  const header = atob(content.slice(0, 24));
  if (mime === "image/bmp" && bytes >= 26 && header.startsWith("BM")) return bytes;
  if (mime === "image/x-icon" && bytes >= 22 && header.startsWith("\0\0\0") && header.slice(4, 6) !== "\0\0") return bytes;
  if (mime === "image/avif" && header.slice(4, 8) === "ftyp" && /^avi[fs]$/u.test(header.slice(8, 12))) return bytes;
}

// src/workbench-image.ts
function workspaceImage(path23, bytes) {
  const imageMime = explorerImageMime(path23);
  if (!bytes.length) return { path: path23, content: "", bytes: 0, sha256: hash(bytes) };
  const content = bytes.toString("base64");
  assert(
    imageMime && explorerImageBytes(content, imageMime) === bytes.length,
    415,
    "IMAGE_FORMAT",
    "Il contenuto non corrisponde al formato dell\u2019immagine."
  );
  return { path: path23, imageMime, content, bytes: bytes.length, sha256: hash(bytes) };
}

// src/execution/locate-file.ts
import { lstat as lstat3, opendir, realpath as realpath2 } from "node:fs/promises";
import path3 from "node:path";

// src/shared/chat-destination.ts
var buildDirectory = /(?:^|\/)(?:build|dist)(?:\/|$)/i;

// src/execution/locate-file.ts
function locationParts(query, exact = false) {
  const parts = typeof query === "string" ? query.split("/") : [];
  assert(
    parts.length > 0 && parts.length <= (exact ? 256 : 32) && query.length <= (exact ? 4096 : 500) && (exact || parts.at(-1).length >= 2 && parts.at(-1).length <= 255) && parts.every((part) => part && part !== "." && part !== ".." && part.trim() === part && !/[:\\<>|?"*\p{Cc}\p{Cf}]/u.test(part) && !part.endsWith(".") && (process.platform !== "win32" || !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part)) && (buildDirectory.test(part) || !workbenchProtectedPath(part))),
    400,
    "FILE_QUERY",
    "Indica il nome o il percorso relativo del file o della cartella."
  );
  return parts;
}
async function locateFile(root, name, signal, reserved = () => false, mode = "suffix") {
  signal.throwIfAborted();
  const parts = locationParts(name, mode === "exact");
  assert(
    path3.isAbsolute(root) && !workbenchProtectedPath(root) && !reserved(root) && await realpath2(root) === root,
    403,
    "PATH_BOUNDARY",
    "Cartella non accessibile."
  );
  const before = await lstat3(root);
  assert(before.isDirectory() && !before.isSymbolicLink(), 403, "PATH_BOUNDARY", "Cartella non accessibile.");
  const workspace = new Workspace(root, signal);
  const entries2 = [];
  const key = (part) => process.platform === "win32" ? part.toLowerCase() : part;
  const expected = key(parts[0]);
  const directoryLimit = 600;
  let probes = 0;
  async function probe(relative) {
    if (++probes > directoryLimit) {
      truncated = true;
      return;
    }
    let file = root;
    try {
      const segments = relative.split("/");
      for (const [index, part] of segments.entries()) {
        signal.throwIfAborted();
        file = path3.join(file, part);
        if (reserved(file) || file.length > 4096) return;
        const stat2 = await lstat3(file);
        if (stat2.isSymbolicLink() || !stat2.isDirectory() && (!stat2.isFile() || stat2.nlink !== 1)) {
          assert(mode !== "exact", 403, "PATH_BOUNDARY", "Percorso non accessibile.");
          return;
        }
        if (index + 1 < segments.length) {
          if (!stat2.isDirectory()) return;
          continue;
        }
        const canonical = await realpath2(file);
        if (path3.relative(file, canonical) !== "" || reserved(canonical)) return;
        if (entries2.length >= 100) {
          truncated = true;
          return;
        }
        entries2.push({ name: path3.basename(canonical), path: canonical, kind: stat2.isDirectory() ? "directory" : "file" });
      }
    } catch (reason) {
      signal.throwIfAborted();
      if (["ENOENT", "ENOTDIR"].includes(reason.code ?? "")) return;
      if (mode === "exact") throw reason;
      truncated = true;
    }
  }
  let examined = 0, visited = 0, truncated = false;
  const pending = mode === "exact" ? [] : [{ relative: ".", depth: 0, priority: 0 }];
  if (mode === "exact") await probe(name);
  const full = () => examined >= 12e3 || entries2.length >= 100;
  const visit = async ({ relative, depth, priority }) => {
    signal.throwIfAborted();
    const folder = await workspace.resolve(relative).catch(() => void 0);
    if (!folder || folder !== path3.resolve(root, relative)) {
      truncated = true;
      return;
    }
    if (reserved(folder)) return;
    const stream = await opendir(folder, { bufferSize: 128 }).catch(() => void 0);
    if (!stream) {
      truncated = true;
      return;
    }
    let children = 0;
    for await (const item of stream) {
      signal.throwIfAborted();
      if (full()) {
        truncated = true;
        return;
      }
      ++examined;
      if (item.isSymbolicLink() || !(item.isFile() || item.isDirectory()) || item.name.includes("\\")) continue;
      const requested = key(item.name) === expected;
      const protectedEntry = workbenchProtectedPath(item.name);
      if (protectedEntry && !(requested && buildDirectory.test(item.name))) continue;
      const absolute = path3.join(folder, item.name);
      if (reserved(absolute)) continue;
      if (requested && (parts.length === 1 || item.isDirectory()))
        await probe(path3.posix.join(relative, item.name, ...parts.slice(1)));
      if (protectedEntry || !item.isDirectory()) continue;
      if (depth >= 8 || children >= directoryLimit - visited || absolute.length > 4096 || /^(?:vendor|coverage|__pycache__)$/i.test(item.name)) {
        truncated = true;
        continue;
      }
      const rank = priority + 1 + (depth ? children : 0);
      pending.push({ relative: path3.posix.join(relative, item.name), depth: depth + 1, priority: rank });
      ++children;
    }
  };
  while (pending.length) {
    if (full()) {
      truncated = true;
      break;
    }
    const batch = pending.splice(0, 6);
    visited += batch.length;
    await Promise.all(batch.map(visit));
    pending.sort((a, b) => a.priority - b.priority);
    if (pending.length > directoryLimit - visited) {
      pending.length = directoryLimit - visited;
      truncated = true;
    }
  }
  signal.throwIfAborted();
  assert(
    await realpath2(root) === root && directoryIdentity(await lstat3(root)) === directoryIdentity(before),
    409,
    "DIRECTORY_CHANGED",
    "La cartella \xE8 cambiata. Aggiorna la vista."
  );
  return { rootPath: root, entries: entries2.sort((a, b) => a.path.localeCompare(b.path, "en")), truncated, coverageVerified: true };
}

// src/execution/workbench-fs.ts
import path4 from "node:path";
import os from "node:os";
import { lstat as lstat4, mkdir as mkdir2, opendir as opendir2, readFile, realpath as realpath3, rename, rmdir } from "node:fs/promises";
async function machineFingerprint() {
  const value2 = (await readFile("/etc/machine-id", "utf8")).trim();
  assert(/^[a-f0-9]{32}$/iu.test(value2), 503, "MACHINE_IDENTITY", "Identit\xE0 fisica del server non disponibile.");
  return "machine-sha256:" + sha256("yed1z-machine-v1\0" + value2.toLowerCase());
}
function isWorkbenchRead(kind) {
  return ["browse-directory", "attest-workspace", "inspect-file", "scan-workbench", "inspect-workbench-entry"].includes(kind);
}
async function entryIdentity(workspace, relative) {
  const absolute = await workspace.resolve(relative);
  assert(absolute !== workspace.root && !workbenchProtectedPath(relative), 403, "PROTECTED_PATH", "Seleziona un file o una sottocartella del progetto.");
  const s = await lstat4(absolute);
  assert(!s.isSymbolicLink() && (s.isFile() || s.isDirectory()), 403, "PROTECTED_PATH", "Il percorso non \xE8 un file o una directory reale.");
  return { path: absolute, name: path4.basename(absolute), kind: s.isDirectory() ? "directory" : "file", identity: sha256(JSON.stringify([absolute, s.dev, s.ino, s.ctimeMs, s.mtimeMs, s.size])) };
}
async function executeWorkbenchTrash(request2) {
  const { operation: op, operationId, signal } = request2;
  assert(op.kind === "trash-workbench-entry" && operationId && /^trash_[a-f0-9]{32}$/u.test(operationId), 400, "RUNNER_REQUEST", "Identificativo cestino non valido.");
  const startedAt = (/* @__PURE__ */ new Date()).toISOString();
  const root = await workspaceRoot(request2.target.workspaceRoot, request2.workspace);
  assert(!workbenchProtectedPath(root), 403, "PROTECTED_PATH", "La root contiene dati riservati.");
  const workspace = new Workspace(root, signal);
  const item = await entryIdentity(workspace, op.path);
  const journal = request2.target.runnerStateDirectory ? await realpath3(request2.target.runnerStateDirectory).catch(() => path4.resolve(request2.target.runnerStateDirectory)) : void 0;
  assert(!journal || !(journal === item.path || journal.startsWith(item.path + path4.sep) || item.path.startsWith(journal + path4.sep)), 403, "RUNNER_STATE_PROTECTED", "Il journal del nodo \xE8 protetto.");
  const unchanged2 = () => ({ ok: false, output: "Il file \xE8 cambiato. Riapri la conferma.", evidence: [] });
  const parentMatches = async () => !op.boundedPath || await realpath3(root) === root && directoryIdentity(await lstat4(root)) === op.directoryIdentity;
  if (op.boundedPath) {
    assert(
      item.kind === "file" && item.name === op.path && (await lstat4(item.path)).nlink === 1,
      403,
      "PROTECTED_PATH",
      "Seleziona un singolo file regolare."
    );
    if (await machineFingerprint() !== op.machineIdentity || !await parentMatches()) return unchanged2();
  }
  if (item.identity !== op.identity) return unchanged2();
  const approved = await request2.approve({ kind: "write", title: "Sposta nel cestino", detail: item.path, targetId: request2.target.id, workspace: request2.workspace ?? ".", digest: item.identity });
  if (!approved) return { ok: false, denied: true, output: "Operazione annullata.", evidence: [] };
  await request2.assertWritable?.();
  signal.throwIfAborted();
  if (!await parentMatches() || (await entryIdentity(workspace, op.path)).identity !== op.identity) return unchanged2();
  const metadata = path4.join(root, ".git");
  const git4 = await lstat4(metadata).catch(() => void 0);
  const trash = path4.join(git4?.isDirectory() && !git4.isSymbolicLink() && await realpath3(metadata) === metadata ? metadata : root, WORKBENCH_TRASH);
  assert(!journal || !(journal === trash || journal.startsWith(trash + path4.sep) || trash.startsWith(journal + path4.sep)), 403, "RUNNER_STATE_PROTECTED", "Il journal del nodo \xE8 protetto.");
  await mkdir2(trash, { mode: 448 }).catch((error2) => {
    if (error2?.code !== "EEXIST") throw error2;
  });
  const location = await lstat4(trash);
  assert(location.isDirectory() && !location.isSymbolicLink() && await realpath3(trash) === trash, 403, "PROTECTED_PATH", "Il cestino del progetto deve essere una directory reale.");
  const slot = path4.join(trash, operationId);
  await mkdir2(slot, { mode: 448 });
  const destination = path4.join(slot, item.name);
  try {
    if (!await parentMatches() || await realpath3(slot) !== slot || (await entryIdentity(workspace, op.path)).identity !== op.identity) {
      await rmdir(slot).catch(() => {
      });
      return unchanged2();
    }
    signal.throwIfAborted();
    await rename(item.path, destination);
  } catch (error2) {
    await rmdir(slot).catch(() => {
    });
    throw error2;
  }
  const data = { path: item.path, trashPath: destination };
  return { ok: true, output: "Spostato nel cestino.", data, evidence: [{ kind: op.kind, targetId: request2.target.id, workspace: request2.workspace ?? ".", operationId, startedAt, finishedAt: (/* @__PURE__ */ new Date()).toISOString() }] };
}
var scanIgnored = /* @__PURE__ */ new Set(["node_modules", "vendor", "dist", "build", "artifacts", "coverage", ".git", ".next", ".venv", "venv", "__pycache__"]);
function describeEntry(entry, full, relative, adminBrowse = false) {
  const restricted = workbenchProtectedPath(relative);
  const browseOnly = adminBrowse && restricted && (entry.isDirectory() || entry.isFile() && adminPreviewAllowed(relative));
  const restriction = entry.isSymbolicLink() ? "symlink" : !entry.isDirectory() && !entry.isFile() ? "special" : restricted && !browseOnly ? "protected" : void 0;
  return { name: entry.name, path: full, kind: entry.isDirectory() ? "directory" : "file", ...restriction && { restriction }, ...browseOnly && { browseOnly: true } };
}
async function repositories(workspace, cursor, reserved) {
  const start = Date.now(), rootPath = workspace.root;
  const entries2 = [];
  let visited = 0, bytes = 0, truncated = false;
  const pending = [];
  const children = async (relative, restoring = false) => {
    workspace.signal.throwIfAborted();
    const absolute = await workspace.resolve(relative);
    assert(
      absolute === path4.resolve(rootPath, relative) && !reserved(absolute) && !workbenchProtectedPath(relative),
      403,
      "WORKSPACE_ROOT",
      "Cartella non disponibile per la ricerca Git."
    );
    const folders = [];
    const stream = await opendir2(absolute, { bufferSize: 256 });
    for await (const entry of stream) {
      workspace.signal.throwIfAborted();
      if (entry.isSymbolicLink()) continue;
      if (entry.name === ".git" || process.platform === "win32" && entry.name.toLowerCase() === ".git") {
        if (!restoring && (entry.isDirectory() || entry.isFile()) && !reserved(path4.join(absolute, entry.name))) {
          const repo = { name: path4.basename(absolute), path: absolute, kind: "directory" };
          entries2.push(repo);
          bytes += Buffer.byteLength(JSON.stringify(repo));
        }
      } else if (entry.isDirectory() && !workbenchProtectedPath(entry.name) && !reserved(path4.join(absolute, entry.name))) {
        folders.push(entry.name);
      }
    }
    return folders.sort();
  };
  if (cursor !== void 0) {
    assert(
      typeof cursor === "string" && cursor.length > 0 && cursor.length <= 4096 && !cursor.includes("\\") && cursor.split("/").every((part) => part && part !== "." && part !== "..") && !workbenchProtectedPath(cursor),
      400,
      "CURSOR",
      "Posizione di ricerca Git non valida."
    );
    let parent = ".";
    for (const component of cursor.split("/")) {
      const names = await children(parent, true);
      const index = names.indexOf(component);
      assert(index >= 0, 409, "DIRECTORY_CHANGED", "La cartella \xE8 cambiata. Aggiorna i repository.");
      for (let i = names.length - 1; i > index; i--) pending.push(path4.posix.join(parent, names[i]));
      parent = path4.posix.join(parent, component);
    }
    pending.push(parent);
  } else pending.push(".");
  while (pending.length) {
    workspace.signal.throwIfAborted();
    const relative = pending.pop();
    if (relative.length > 4096 || relative.includes("\\")) {
      truncated = true;
      continue;
    }
    if (visited && (visited >= 1024 || entries2.length >= 128 || bytes >= 3e5 || Date.now() - start >= 2e3)) {
      return { rootPath, entries: entries2, truncated, nextCursor: relative, coverageVerified: true };
    }
    visited++;
    try {
      const names = await children(relative);
      for (let i = names.length - 1; i >= 0; i--) pending.push(path4.posix.join(relative, names[i]));
    } catch (error2) {
      workspace.signal.throwIfAborted();
      if (relative === "." || error2 instanceof AppError) throw error2;
      truncated = true;
    }
  }
  return { rootPath, entries: entries2, truncated, coverageVerified: true };
}
async function scan(workspace, mode, reserved, adminRoot) {
  if ("repositories" in mode && mode.repositories === true) return repositories(workspace, mode.cursor, reserved);
  const explorer = "view" in mode && mode.view === "explorer";
  const query = "query" in mode && typeof mode.query === "string" ? mode.query.trim().toLocaleLowerCase() : "";
  assert(query.length >= 2 && query.length <= 120, 400, "FILE_QUERY", "Inserisci almeno due caratteri del nome.");
  const entries2 = [];
  const directories = [{ relative: ".", depth: 0 }];
  let visited = 0, examined = 0, truncated = false;
  for (const { relative, depth } of directories) {
    workspace.signal.throwIfAborted();
    if (++visited > 600 || entries2.length >= 100 || examined >= 12e3) {
      truncated = true;
      break;
    }
    const absolute = await workspace.resolve(relative).catch(() => void 0);
    if (!absolute) {
      truncated = true;
      continue;
    }
    if (reserved(absolute)) continue;
    const stream = await opendir2(absolute).catch(() => void 0);
    if (!stream) {
      truncated = true;
      continue;
    }
    for await (const entry of stream) {
      workspace.signal.throwIfAborted();
      if (++examined > 12e3 || entries2.length >= 100) {
        truncated = true;
        break;
      }
      const item = path4.posix.join(relative, entry.name), full = path4.join(absolute, entry.name);
      if (reserved(full)) continue;
      const child = describeEntry(entry, full, adminRoot ? path4.relative(adminRoot, full) : item, !!adminRoot);
      const matches = entry.name.toLocaleLowerCase().includes(query);
      if (child.restriction) {
        if (explorer && matches) entries2.push(child);
        continue;
      }
      if (workbenchProtectedPath(item) || scanIgnored.has(entry.name.toLowerCase())) {
        if (explorer && matches) entries2.push(child);
        truncated = true;
        continue;
      }
      if (matches) entries2.push(child);
      if (entry.isDirectory()) {
        if (depth < 5 && directories.length <= 600) directories.push({ relative: item, depth: depth + 1 });
        else truncated = true;
      }
    }
  }
  return { rootPath: workspace.root, entries: entries2.sort((a, b) => a.path.localeCompare(b.path, "en")), truncated, coverageVerified: true };
}
async function executeWorkbenchRead(request2) {
  try {
    return await readWorkbench(request2);
  } catch (error2) {
    if (error2 instanceof AppError) throw error2;
    const code = error2?.code;
    if (code === "ENOENT" || code === "ENOTDIR") throw new AppError(404, "PATH_NOT_FOUND", "La cartella o il file non esiste su questo server.");
    if (code === "EACCES" || code === "EPERM" || error2 instanceof Error && /^(Invalid |Path escapes|Symlinks are not allowed)/u.test(error2.message)) throw new AppError(403, "PATH_BOUNDARY", "Percorso non consentito: controlla la root autorizzata, i permessi e i collegamenti simbolici.");
    if (error2 instanceof Error && /^(Binary files|Workspace text)/u.test(error2.message)) throw new AppError(415, "FILE_ENCODING", "L\u2019anteprima richiede un file di testo UTF-8.");
    if (error2 instanceof Error && /^Expected a regular file/u.test(error2.message)) throw new AppError(413, "FILE_LIMIT", "L\u2019anteprima supporta file regolari fino a 500 KB, senza hard link.");
    throw error2;
  }
}
async function readWorkbench(request2) {
  const startedAt = (/* @__PURE__ */ new Date()).toISOString(), operation = request2.operation;
  assert(isWorkbenchRead(operation.kind), 400, "WORKBENCH_OPERATION", "Operazione di lettura sconosciuta.");
  await request2.assertReadable?.();
  request2.signal.throwIfAborted();
  const root = await workspaceRoot(request2.target.workspaceRoot, request2.workspace);
  assert(!workbenchProtectedPath(root), 403, "PROTECTED_PATH", "La root configurata contiene dati riservati.");
  const adminBrowse = "adminBrowse" in operation && operation.adminBrowse === true && (operation.kind === "inspect-file" || operation.view === "explorer" && (operation.kind === "browse-directory" || !operation.destination));
  const workspace = adminBrowse ? new WorkspaceReader(root, request2.signal, adminPreviewAllowed) : new Workspace(root, request2.signal);
  const journal = request2.target.runnerStateDirectory ? await realpath3(request2.target.runnerStateDirectory).catch(() => path4.resolve(request2.target.runnerStateDirectory)) : void 0;
  const reserved = (absolute) => !!journal && (absolute === journal || absolute.startsWith(journal + path4.sep));
  const relative = ("path" in operation ? operation.path : void 0) || ".";
  const browseOnly = workbenchProtectedPath(relative);
  assert(
    !browseOnly || adminBrowse && (operation.kind !== "inspect-file" || adminPreviewAllowed(relative)),
    403,
    "PROTECTED_PATH",
    "Questo percorso consente solo la consultazione del nome."
  );
  const resolved = await workspace.resolve(relative);
  assert(!reserved(resolved), 403, "RUNNER_STATE_PROTECTED", "Il journal persistente del nodo non \xE8 esposto nell\u2019explorer.");
  let data;
  if (operation.kind === "scan-workbench") {
    if ("query" in operation && operation.destination) {
      assert(
        operation.view === "explorer" && (operation.destination === "suffix" || operation.destination === "exact"),
        400,
        "FILE_QUERY",
        "Richiesta di ricerca non valida."
      );
      data = await locateFile(resolved, operation.query, request2.signal, reserved, operation.destination);
    } else data = await scan(new Workspace(resolved, request2.signal), operation, reserved, adminBrowse ? root : void 0);
  } else if (operation.kind === "inspect-workbench-entry") {
    data = await entryIdentity(workspace, relative);
  } else if (operation.kind === "inspect-file") {
    if (browseOnly && explorerImageMime(relative)) {
      data = { ...workspaceImage(resolved, await workspace.readOutput(relative)), browseOnly: true };
    } else {
      const content = await workspace.read(relative);
      data = { path: resolved, content, sha256: sha256(content), bytes: Buffer.byteLength(content), ...browseOnly && { browseOnly: true } };
    }
  } else {
    const before = await lstat4(resolved);
    assert(before.isDirectory() && !before.isSymbolicLink(), 400, "DIRECTORY", "Seleziona una directory reale.");
    if (operation.kind === "attest-workspace") {
      const rootPath = await realpath3(request2.target.workspaceRoot);
      const home = await realpath3(process.platform === "win32" ? "C:\\Users" : os.homedir()).catch(() => void 0);
      const homeRelative = home && path4.relative(rootPath, home);
      const homePath = home && homeRelative !== void 0 && homeRelative !== ".." && !homeRelative.startsWith(".." + path4.sep) && !path4.isAbsolute(homeRelative) ? home : void 0;
      data = {
        schema: "yed1z.workspace.v1",
        homePath,
        targetId: request2.target.id,
        machineIdentity: await machineFingerprint(),
        hostname: os.hostname(),
        rootPath,
        path: await realpath3(resolved),
        relativePath: path4.relative(rootPath, resolved) || ".",
        checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
        directoryIdentity: directoryIdentity(before),
        runnerStateDirectory: journal,
        runnerGeneration: request2.target.runnerGeneration || 1,
        resourceMachineId: request2.target.resourceMachineId || "local:" + os.hostname()
      };
    } else {
      const explorer = operation.kind === "browse-directory" && operation.view === "explorer";
      const entries2 = [];
      let omitted = 0, count = 0;
      for await (const entry of await opendir2(resolved)) {
        request2.signal.throwIfAborted();
        assert(++count <= 2e4, 413, "DIRECTORY_LARGE", "Directory con oltre 20.000 elementi: scegli una sottocartella.");
        const entryPath = path4.join(resolved, entry.name), entryRelative = path4.relative(root, entryPath);
        if (reserved(entryPath)) {
          if (!explorer) omitted++;
          continue;
        }
        const child = describeEntry(entry, entryPath, entryRelative, adminBrowse);
        if (child.restriction && !explorer) {
          omitted++;
          continue;
        }
        entries2.push(child);
      }
      entries2.sort((a, b) => Number(b.kind === "directory") - Number(a.kind === "directory") || a.name.localeCompare(b.name, "en"));
      const fingerprint = sha256(JSON.stringify([resolved, before.dev, before.ino, before.mtimeMs, entries2]));
      let offset = 0;
      if ("cursor" in operation && operation.cursor) {
        try {
          const parsed = JSON.parse(Buffer.from(operation.cursor, "base64url").toString("utf8"));
          assert(
            parsed.fingerprint === fingerprint && Number.isInteger(parsed.offset) && parsed.offset >= 0 && parsed.offset <= entries2.length,
            409,
            "DIRECTORY_CHANGED",
            "La cartella \xE8 cambiata: aggiornala prima di continuare."
          );
          offset = parsed.offset;
        } catch (error2) {
          if (error2 instanceof Error && "status" in error2) throw error2;
          assert(false, 400, "CURSOR", "Cursore directory non valido.");
        }
      }
      const page = entries2.slice(offset, offset + 200);
      if (!explorer && operation.kind === "browse-directory") {
        for (const item of page) {
          if (item.kind !== "file" || item.restriction || item.browseOnly || !/\.(?:part|partial|crdownload|safetensors|gguf|onnx|bin|pt|pth)$/iu.test(item.name)) continue;
          request2.signal.throwIfAborted();
          const current = await lstat4(item.path).catch(() => void 0);
          if (current?.isFile() && current.nlink === 1) {
            item.size = current.size;
            item.modifiedAt = current.mtime.toISOString();
          }
        }
      }
      data = {
        rootPath: root,
        path: resolved,
        ...browseOnly && { browseOnly: true },
        parent: resolved === root ? void 0 : path4.dirname(resolved),
        entries: page,
        omitted,
        nextCursor: offset + page.length < entries2.length ? Buffer.from(JSON.stringify({ fingerprint, offset: offset + page.length })).toString("base64url") : void 0
      };
    }
    const after = await lstat4(await workspace.resolve(relative));
    assert(before.dev === after.dev && before.ino === after.ino && !after.isSymbolicLink(), 409, "DIRECTORY_CHANGED", "La directory \xE8 cambiata durante la lettura.");
  }
  await request2.assertReadable?.();
  return { ok: true, output: adminBrowse && operation.kind === "inspect-file" ? "" : JSON.stringify(data), data, evidence: [{ kind: operation.kind, targetId: request2.target.id, workspace: request2.workspace || ".", startedAt, finishedAt: (/* @__PURE__ */ new Date()).toISOString() }] };
}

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
function writePatch(path23, before, after) {
  const lines = (text) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const old = lines(before ?? ""), next = lines(after ?? ""), changes = changedRanges(old, next);
  const name = (prefix) => /[\s"\\]/.test(path23) ? JSON.stringify(prefix + path23) : prefix + path23;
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
  return { text: patch, truncated, path: path23 };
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
  for (const [path23, sha2562] of after) {
    const previous = before.get(path23);
    if (previous !== sha2562) changes.push({ path: path23, beforeSha256: previous ?? null, sha256: sha2562 });
  }
  for (const [path23, beforeSha256] of before) {
    if (!after.has(path23)) changes.push({ path: path23, beforeSha256, sha256: null });
  }
  return changes;
}
function previousTextSnapshot() {
  const texts = /* @__PURE__ */ new Map();
  let bytes = 0;
  return {
    texts,
    canRememberText: (path23, size) => texts.size < 256 && size <= 128e3 && bytes + size <= 2e6 && !workbenchProtectedPath(path23),
    rememberText: (path23, content) => {
      if (content.includes(0)) return;
      try {
        const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(content);
        texts.set(path23, text);
        bytes += content.length;
      } catch {
      }
    }
  };
}
async function observedPatches(workspace, previous, changes, observation2) {
  const evidence = [];
  for (const change of changes.slice(0, 8)) {
    if (!isFileObservation(change)) continue;
    const before = previous.get(change.path);
    if (change.beforeSha256 !== null && (before === void 0 || sha256(before) !== change.beforeSha256)) continue;
    let after;
    if (change.sha256 !== null) {
      try {
        after = await workspace.read(change.path);
      } catch {
        workspace.signal.throwIfAborted();
        continue;
      }
      if (sha256(after) !== change.sha256) continue;
    }
    evidence.push({ ...observation2, kind: "file-change", patch: writePatch(change.path, before, after) });
  }
  return evidence;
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
  const directory = await mkdtemp2(path5.join(tmpdir(), "yed1z-mounts-"));
  const file = path5.join(directory, "args");
  let handle;
  try {
    await writeFile2(file, args.join("\0") + "\0", { flag: "wx", mode: 384 });
    handle = await open3(file, constants3.O_RDONLY | constants3.O_NOFOLLOW);
    await rm2(directory, { recursive: true });
    return handle;
  } catch (error2) {
    await handle?.close();
    await rm2(directory, { recursive: true, force: true });
    throw error2;
  }
}
async function commandSandboxAvailable(signal) {
  if (process.platform !== "linux") return false;
  let system, mountArgs, unit;
  try {
    const bwrap = await lstat5("/usr/bin/bwrap");
    if (!bwrap.isFile() || bwrap.uid !== 0 || (bwrap.mode & 3090) !== 0) return false;
    const runtime = await nodeRuntime();
    if (!runtime) return false;
    system = await open3("/usr", constants3.O_RDONLY | constants3.O_DIRECTORY);
    const marker = "yed1z-sandbox-" + randomUUID3();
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
    typeof value2.executable === "string" && value2.executable.length > 0 && value2.executable.length <= 4096 && !/[\x00-\x1f\x7f]/u.test(value2.executable) && Array.isArray(value2.args) && value2.args.length <= 99 && value2.args.every((arg) => typeof arg === "string" && arg.length <= 16384 && !arg.includes("\0")) && JSON.stringify(value2.args).length <= 65536 && (value2.cwd === void 0 || typeof value2.cwd === "string") && (value2.timeoutMs === void 0 || Number.isSafeInteger(value2.timeoutMs) && value2.timeoutMs >= 50 && value2.timeoutMs <= MAX_PROCESS_MS),
    400,
    "COMMAND_ARGUMENTS",
    "Specifica eseguibile, argomenti e directory entro i limiti del terminale."
  );
}
var within = (root, file) => file === root || file.startsWith(root + path5.sep);
async function nodeRuntime() {
  const candidates = process.versions.electron ? (process.env.PATH ?? "").split(path5.delimiter).filter(path5.isAbsolute).map((folder) => path5.join(folder, "node")) : [process.execPath];
  for (const candidate of candidates) {
    const node = await realpath4(candidate).catch(() => void 0);
    if (!node) continue;
    const entry = await lstat5(node);
    if (!entry.isFile() || entry.nlink !== 1) continue;
    try {
      await access(node, constants3.X_OK);
    } catch {
      continue;
    }
    const parent = path5.dirname(node);
    return { node, root: path5.basename(parent) === "bin" ? path5.dirname(parent) : parent };
  }
}
function unavailableExecutable() {
  return {
    ok: false,
    output: "Comando non avviato. Eseguibile non disponibile nell\u2019ambiente autorizzato. Verifica il nome, il percorso o un\u2019alternativa disponibile.",
    data: { notStarted: true, reason: "executable_unavailable" },
    evidence: []
  };
}
async function executablePath(executable, root) {
  const runtime = await nodeRuntime();
  const candidates = path5.isAbsolute(executable) ? [executable] : executable.includes("/") ? [path5.resolve(root, executable)] : executable === "node" && runtime ? [runtime.node] : (process.env.PATH ?? "/usr/bin:/bin").split(path5.delimiter).filter(path5.isAbsolute).map((folder) => path5.join(folder, executable));
  for (const candidate of candidates) {
    const absolute = await realpath4(candidate).catch(() => void 0);
    if (!absolute) continue;
    if (!within("/usr", absolute) && !(runtime && (absolute === runtime.node || within(path5.join(runtime.root, "lib/node_modules/npm"), absolute))) && !within(root, absolute)) continue;
    if (within(root, absolute) && commandPrivatePath(path5.relative(root, absolute))) continue;
    const entry = await lstat5(absolute);
    if (!entry.isFile() || entry.nlink !== 1) continue;
    try {
      await access(absolute, constants3.X_OK);
      return absolute;
    } catch {
    }
  }
}
var buildDirectories = /* @__PURE__ */ new Set(["node_modules", ".venv", "venv", ".next", "dist", "build"]);
var privateHomeFiles = /* @__PURE__ */ new Set([".bashrc", ".bash_profile", ".bash_login", ".bash_logout", ".profile", ".zshrc", ".zprofile", ".zshenv", ".zlogin", ".zlogout", ".claude.json"]);
function commandPrivatePath(relative) {
  return relative.split("/").some((part) => privateHomeFiles.has(part.toLowerCase()) || !buildDirectories.has(part.toLowerCase()) && workbenchProtectedPath(part));
}
function pathArguments(executable, args) {
  const name = path5.basename(executable);
  const code = /^(?:python[\d.]*|bash|dash|sh|zsh)$/u.test(name) ? /^-[a-zA-Z]*c$/u : /^(?:node|nodejs|ruby|perl)$/u.test(name) ? /^(?:-[ep]|--eval|--print)$/u : void 0;
  return args.filter((arg, i) => arg && !arg.startsWith("-") && !/[\x00-\x1f\x7f]/u.test(arg) && !(i && code?.test(args[i - 1])) && Buffer.byteLength(arg) < 4096 && arg.split("/").every((part) => Buffer.byteLength(part) <= 255));
}
async function homeCommandDirectories(root, cwd, executable, args, narrow = false) {
  if (root !== homedir() && !/^\/home\/[^/]+$/u.test(root)) return;
  const directories = /* @__PURE__ */ new Set();
  for (const candidate of [cwd, executable, ...pathArguments(executable, args)]) {
    const absolute = path5.resolve(cwd, candidate);
    if (!within(root, absolute) || absolute === root) continue;
    let directory = "";
    for (const child of path5.relative(root, absolute).split(path5.sep)) {
      if (commandPrivatePath(child)) break;
      const relative = path5.join(directory, child);
      const entry = await lstat5(path5.join(root, relative)).catch((error2) => {
        if (error2.code === "ENOENT" || error2.code === "ENAMETOOLONG") return;
        throw error2;
      });
      if (!entry?.isDirectory()) break;
      directory = relative;
      if (!narrow) break;
    }
    if (directory) directories.add(directory);
  }
  return directories;
}
var largeWorkspace = "Comando non avviato. La cartella \xE8 troppo ampia. Restringi cwd e gli argomenti a una sottocartella. Per cercare file usa find_files o list_files nelle singole cartelle.";
async function masks(root, fd, signal, homeDirectories, approvedLinks) {
  const result2 = [], queue = ["."];
  let entries2 = 0, bytes = 0;
  const links = approvedLinks ?? new DependencyLinks();
  const mount = (...flags) => {
    result2.push(...flags);
    for (const arg of flags) bytes += Buffer.byteLength(arg) + 1;
    assert(bytes <= maximumMountBytes, 409, "COMMAND_WORKSPACE_LIMIT", "Troppi percorsi protetti: seleziona una sottocartella.");
  };
  const selected = homeDirectories && [...homeDirectories];
  const hidden = /* @__PURE__ */ new Set();
  for (const directory of queue) {
    signal.throwIfAborted();
    assert(queue.length <= 4e3 && entries2 <= 1e5, 409, "COMMAND_WORKSPACE_LIMIT", largeWorkspace);
    const stream = await opendir3(path5.join("/proc/self/fd/" + fd, directory));
    for await (const entry of stream) {
      signal.throwIfAborted();
      assert(++entries2 <= 1e5, 409, "COMMAND_WORKSPACE_LIMIT", largeWorkspace);
      const relative = path5.posix.join(directory, entry.name), full = path5.join(root, relative);
      const info = await lstat5(path5.join("/proc/self/fd/" + fd, relative));
      const unselectedDirectory = info.isDirectory() && selected && !selected.some((dir) => within(dir, relative) || within(relative, dir));
      const protectedPath2 = commandPrivatePath(relative);
      if (unselectedDirectory && !protectedPath2) hidden.add(relative);
      if (!protectedPath2 && info.isFile() && info.nlink > 1 && links.collect(relative, info)) continue;
      const privateEntry = unselectedDirectory || protectedPath2 || info.isFile() && info.nlink !== 1 || !info.isFile() && !info.isDirectory() && !info.isSymbolicLink();
      if (privateEntry) {
        assert(!info.isSymbolicLink(), 409, "COMMAND_PRIVATE_LINK", "La cartella contiene un collegamento privato. Seleziona una sottocartella disgiunta.");
        const flags = info.isDirectory() ? ["--tmpfs", full, "--remount-ro", full] : ["--ro-bind", "/dev/null", full];
        mount(...flags);
      } else if (info.isDirectory()) queue.push(relative);
    }
  }
  const dependencyLinks = await links.mount(root, signal, !!approvedLinks, (source2, relative) => mount("--ro-bind", source2, path5.join(root, relative)));
  return { mounts: result2, hidden, dependencyLinks };
}
function commandView(root, cwd, args, directories, hidden) {
  const view = { hostProcessesVisible: false };
  if (!directories) return view;
  const maskedReferences = /* @__PURE__ */ new Set();
  for (const arg of args) {
    for (const match of arg.matchAll(/["'`]([^"'`\r\n]{1,4096})["'`]/gu)) {
      const absolute = path5.resolve(cwd, match[1]);
      if (!within(root, absolute)) continue;
      let relative = path5.relative(root, absolute);
      while (relative && relative !== ".") {
        if (hidden.has(relative)) {
          maskedReferences.add(relative);
          break;
        }
        relative = path5.dirname(relative);
      }
    }
  }
  return { ...view, homeDirectories: [...directories].sort(), maskedReferences: [...maskedReferences].sort() };
}
async function executeControlledCommand(request2, workspace, op) {
  validateProposedProcess(op);
  if (!await commandSandboxAvailable(request2.signal)) throw unavailable();
  const cwd = await workspace.resolve(op.cwd ?? ".");
  assert(!commandPrivatePath(cwd), 403, "COMMAND_DIRECTORY", "La directory contiene dati privati.");
  const root = workspace.root, executable = await executablePath(op.executable, root), handles = [];
  request2.signal.throwIfAborted();
  if (!executable) return unavailableExecutable();
  const links = new DependencyLinks();
  try {
    for (const file of [root, cwd, executable]) handles.push(await open3(file, constants3.O_RDONLY | constants3.O_NOFOLLOW | (file === executable ? 0 : constants3.O_DIRECTORY)));
    const [rootHandle, cwdHandle, exeHandle] = handles;
    const rootIdentity = directoryIdentity(await rootHandle.stat()), cwdIdentity = directoryIdentity(await cwdHandle.stat());
    const exe = await exeHandle.stat(), exeIdentity = sha256(JSON.stringify([exe.dev, exe.ino, exe.size, exe.ctimeMs, exe.mtimeMs]));
    const check3 = async () => {
      request2.signal.throwIfAborted();
      await request2.assertWritable?.();
      assert(
        await realpath4(root) === root && directoryIdentity(await lstat5(root)) === rootIdentity && await realpath4(cwd) === cwd && directoryIdentity(await lstat5(cwd)) === cwdIdentity,
        409,
        "WORKSPACE_CHANGED",
        "La destinazione del terminale \xE8 cambiata. Seleziona di nuovo la cartella."
      );
      const current = await lstat5(executable);
      assert(
        sha256(JSON.stringify([current.dev, current.ino, current.size, current.ctimeMs, current.mtimeMs])) === exeIdentity,
        409,
        "COMMAND_EXECUTABLE_CHANGED",
        "L\u2019eseguibile \xE8 cambiato dopo la proposta."
      );
    };
    await check3();
    let homeDirectories = await homeCommandDirectories(root, cwd, executable, op.args);
    let preview;
    try {
      preview = await masks(root, rootHandle.fd, request2.signal, homeDirectories).catch(async (error2) => {
        if (!(error2 instanceof AppError && error2.code === "COMMAND_WORKSPACE_LIMIT" && homeDirectories)) throw error2;
        const narrow = await homeCommandDirectories(root, cwd, executable, op.args, true);
        if (!narrow || [...homeDirectories].every((directory) => narrow.has(directory))) throw error2;
        const restricted = await masks(root, rootHandle.fd, request2.signal, narrow);
        homeDirectories = narrow;
        return restricted;
      });
    } catch (error2) {
      if (request2.target.id.startsWith("editor:") || !(error2 instanceof AppError && error2.code === "COMMAND_WORKSPACE_LIMIT")) throw error2;
      return { ok: false, output: largeWorkspace, data: { notStarted: true, reason: "workspace_limit" }, evidence: [] };
    }
    const timeoutMs = processTimeout(op);
    const detail = `Target: ${request2.target.id}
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
    const info = preview.dependencyLinks;
    const approvalDetail = detail + (homeDirectories ? "\nSottocartelle della home incluse: " + JSON.stringify([...homeDirectories].sort()) : "") + (info ? "\nDipendenze con hard link \xB7 " + info.readOnly + " da verificare in sola lettura \xB7 " + info.masked + " protette" : "");
    const approved = await request2.approve({
      kind: "command",
      requiresExplicitApproval: true,
      title: `Esegui ${op.executable}`,
      detail: approvalDetail,
      targetId: request2.target.id,
      workspace: request2.workspace ?? ".",
      digest: sha256(approvalDetail)
    });
    if (!approved) return { ok: false, denied: true, output: "Comando rifiutato. Comando proposto non eseguito; non riproporre l\u2019effetto con un altro strumento.", evidence: [] };
    await check3();
    const { mounts, hidden, dependencyLinks } = await masks(root, rootHandle.fd, request2.signal, homeDirectories, links);
    const runtime = await nodeRuntime();
    const runtimeArgs = ["--dir", "/runtime/bin"];
    if (runtime) runtimeArgs.push("--ro-bind", runtime.node, "/runtime/bin/node");
    let sandboxExecutable = executable;
    if (runtime?.node === executable) sandboxExecutable = "/runtime/bin/node";
    else if (runtime && !within("/usr", executable)) {
      const npm = path5.join(runtime.root, "lib/node_modules/npm");
      if (within(npm, executable)) {
        assert(await realpath4(npm) === npm, 409, "COMMAND_EXECUTABLE", "Il runtime npm deve essere una directory installata, non un collegamento.");
        const mounted = "/runtime/lib/node_modules/npm";
        runtimeArgs.push("--ro-bind", npm, mounted);
        sandboxExecutable = path5.join(mounted, path5.relative(npm, executable));
      }
    }
    const mountArgs = await sandboxArguments([
      "--bind-fd",
      "4",
      root,
      "--bind-fd",
      "5",
      cwd,
      ...mounts,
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
    const snapshot2 = async (before2 = false) => {
      const files = /* @__PURE__ */ new Map();
      const bounded = new Workspace(root, AbortSignal.any([request2.signal, AbortSignal.timeout(1500)]));
      const exclude = (relative) => workbenchProtectedPath(relative) || commandPrivatePath(relative) || hidden.has(relative);
      try {
        await workspaceDigest(bounded, files, { ...before2 ? previous : void 0, exclude });
        return files;
      } catch {
        request2.signal.throwIfAborted();
        return void 0;
      }
    };
    const before = await snapshot2(true);
    await check3();
    assert(runtime, 409, "COMMAND_SANDBOX_UNAVAILABLE", "Il runtime Node del sandbox non \xE8 disponibile.");
    const scoped = processResourceScope(command, runtime.node, timeoutMs, handles.length);
    let observed, scopeStopped = false;
    try {
      observed = await runProcess(scoped.argv, { signal: request2.signal, timeoutMs, userSystemd: true, passFiles: handles.map((handle) => handle.fd), onProcess: request2.recordProcess });
    } finally {
      scopeStopped = await stopProcessScope(scoped.unit);
    }
    const terminal = terminalReceipt([op.executable, ...op.args], cwd, observed.output, observed.truncated, observed.exitCode);
    if (dependencyLinks) terminal.dependencyLinks = dependencyLinks;
    const visibility = commandView(root, cwd, op.args, homeDirectories, hidden);
    const stopped = (observed.timedOut || observed.cancelled) && scopeStopped && !!request2.operationId;
    const evidence = { ...observed, ...stopped && { sandboxStopConfirmed: true, operationId: request2.operationId }, output: void 0, kind: "process", targetId: request2.target.id, workspace: request2.workspace ?? ".", terminal, visibility };
    const sandbox = { sandbox: COMMAND_SANDBOX, resources: PROCESS_RESOURCES, network: false, visibility };
    const result2 = { ok: observed.ok, output: observed.output, exitCode: observed.exitCode, evidence: [evidence], data: { ...sandbox, fileChangesUnavailable: true } };
    if (observed.cancelled || observed.timedOut) return result2;
    await check3();
    const after = before && await snapshot2();
    if (before && after) {
      const all = compareFileSnapshots(before, after), fileChanges = all.slice(0, 256);
      result2.changedFiles = fileChanges.map((change) => change.path);
      result2.data = { ...sandbox, fileChanges, ...all.length > 256 ? { fileChangesTruncated: true } : {} };
      result2.evidence.push(...await observedPatches(workspace, previous.texts, fileChanges, {
        targetId: evidence.targetId,
        workspace: evidence.workspace,
        startedAt: evidence.startedAt,
        finishedAt: evidence.finishedAt
      }));
    }
    return result2;
  } finally {
    await Promise.all([...handles.map((handle) => handle.close()), links.dispose()]);
  }
}

// src/execution/project-git.ts
function relativeProjectFolder(value2) {
  if (!value2 || value2.length > 4096 || workbenchProtectedPath(value2)) return false;
  return value2.replace(/[\\/]$/u, "").split(/[\\/]/u).every((part) => part === "." || /^[\p{L}\p{N}_.@][\p{L}\p{N}_.@+ -]*$/u.test(part) && !/[. ]$/u.test(part));
}
function projectGit(args) {
  let index = 0;
  const folders = [];
  while (index < args.length) {
    const option = args[index];
    if (option === "--no-pager" || option === "--no-optional-locks" || option === "--literal-pathspecs") {
      index++;
      continue;
    }
    if (option !== "-C") break;
    const folder = args[index + 1];
    if (!folder || !relativeProjectFolder(folder)) return;
    folders.push(folder);
    index += 2;
  }
  const verb = args[index];
  if (!verb || verb.startsWith("-")) return;
  return { verb, tail: args.slice(index + 1), directory: folders.join("/") };
}

// src/execution/server-command.ts
var serverCapability = "admin-server-process-v1";
function supportsServerCommand() {
  return process.platform === "linux" && (process.getuid?.() ?? 0) > 0 && process.getuid?.() === process.geteuid?.();
}
function serverCommandDigest(request2, op) {
  const binding = op.serverExecution;
  return sha256(JSON.stringify([
    serverCapability,
    request2.operationId,
    request2.target.id,
    request2.workspace ?? ".",
    binding.mode,
    binding.machineIdentity,
    binding.directoryIdentity,
    binding.path,
    op.executable,
    op.args,
    op.cwd ?? ".",
    processTimeout(op)
  ]));
}
function serverPath() {
  const home = homedir2();
  const entries2 = (process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin").split(path6.delimiter).filter(path6.isAbsolute);
  if (path6.isAbsolute(home) && !home.includes(path6.delimiter)) entries2.push(path6.join(home, ".local/bin"), path6.join(home, "bin"));
  return [...new Set(entries2)].join(path6.delimiter);
}
async function resolveCommand(name, cwd, search) {
  const choices = name.includes("/") ? [path6.resolve(cwd, name)] : search.split(path6.delimiter).filter(path6.isAbsolute).map((folder) => path6.join(folder, name));
  for (const candidate of choices) {
    try {
      const file = await realpath5(candidate);
      if (!(await lstat6(file)).isFile()) continue;
      await access2(file, constants4.X_OK);
      return { file, candidate };
    } catch {
    }
  }
}
async function identity(file) {
  const st = await lstat6(file);
  return sha256(JSON.stringify([st.dev, st.ino, st.size, st.ctimeMs, st.mtimeMs]));
}
function cleanServerOutput(value2) {
  return visibleToolText(value2.replace(/\x1b\[[0-?]*[ -/]*[@-~]/gu, "").replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gu, "[redacted]").replace(/^[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/u, "[redacted]").replace(/(["'][\w.-]*(?:token|password|passwd|secret|private[_-]?key|api[_-]?key|auth(?:orization)?|credentials?|database_url)[\w.-]*["'][ \t]*:[ \t]*)"(?:[^"\\]|\\.)*"/giu, '$1"[redacted]"').replace(/^([ \t]*(?:export[ \t]+)?(?:[\w.-]*(?:token|password|passwd|secret|private[_-]?key|api[_-]?key|auth|credentials?|database_url)[\w.-]*|\/\/[^\n]*:_authToken|authorization)[ \t]*[:=]).*$/gimu, "$1[redacted]"));
}
async function snapshot(request2, root, cwd, expected) {
  const prefix = path6.relative(root, cwd);
  const hidden = (p) => workbenchProtectedPath(p) || p.split("/").some((part) => part.startsWith("."));
  if (hidden(prefix) || cwd === "/" || cwd === "/home" || request2.target.workspaceSubdirectoriesOnly && (request2.workspace ?? ".") === "." && !prefix) return;
  try {
    const home = await realpath5(homedir2());
    if (cwd === home || home.startsWith(cwd + "/") || await realpath5(cwd) !== cwd || directoryIdentity(await lstat6(cwd)) !== expected) return;
    const files = /* @__PURE__ */ new Map();
    const signal = AbortSignal.any([request2.signal, AbortSignal.timeout(450)]);
    await workspaceDigest(new Workspace(cwd, signal), files, {
      exclude: (name) => hidden(name) || path6.join(cwd, name) === request2.target.runnerStateDirectory
    });
    if (signal.aborted || await realpath5(cwd) !== cwd || directoryIdentity(await lstat6(cwd)) !== expected) return;
    return files;
  } catch {
    return;
  }
}
async function executeServerCommand(request2, workspace, op) {
  validateProposedProcess(op);
  const binding = op.serverExecution, root = workspace.root, relative = op.cwd ?? ".";
  assert(
    request2.target.kind === "local" && supportsServerCommand() && request2.operationId && request2.assertWritable && binding?.mode === "native-v1" && binding.path === root && binding.machineIdentity === await machineFingerprint(),
    403,
    "SERVER_COMMAND_SCOPE",
    "Terminale non disponibile per questa macchina o cartella."
  );
  assert(
    relative && !path6.isAbsolute(relative) && !relative.split("/").includes("..") && !/[\x00-\x1f\x7f]/u.test(relative),
    400,
    "COMMAND_DIRECTORY",
    "Usa una cartella di lavoro relativa alla chat."
  );
  const cwd = path6.resolve(root, relative);
  const journal = request2.target.runnerStateDirectory;
  if (journal) assert(cwd !== journal && !cwd.startsWith(journal + "/"), 403, "RUNNER_STATE_PROTECTED", "La cartella del registro \xE8 riservata.");
  const directory = await lstat6(cwd);
  assert(directory.isDirectory() && await realpath5(cwd) === cwd, 409, "COMMAND_DIRECTORY", "Seleziona una cartella reale.");
  const cwdIdentity = directoryIdentity(directory);
  const search = serverPath(), resolved = await resolveCommand(op.executable, cwd, search);
  if (!resolved) return unavailableExecutable();
  const exeIdentity = await identity(resolved.file), timeoutMs = processTimeout(op);
  const git4 = path6.basename(op.executable) === "git" && projectGit(op.args);
  const gitRoot = git4 && git4.directory ? path6.resolve(cwd, git4.directory) : void 0;
  const gitId = gitRoot && await realpath5(gitRoot) === gitRoot ? directoryIdentity(await lstat6(gitRoot)) : void 0;
  const check3 = async () => {
    request2.signal.throwIfAborted();
    assert(
      await realpath5(root) === root && directoryIdentity(await lstat6(root)) === binding.directoryIdentity && await realpath5(cwd) === cwd && directoryIdentity(await lstat6(cwd)) === cwdIdentity && (!gitId || await realpath5(gitRoot) === gitRoot && directoryIdentity(await lstat6(gitRoot)) === gitId) && await realpath5(resolved.candidate) === resolved.file && await identity(resolved.file) === exeIdentity,
      409,
      "WORKSPACE_CHANGED",
      "La cartella o il programma \xE8 cambiato durante la preparazione."
    );
    await request2.assertWritable();
  };
  await check3();
  const digest3 = serverCommandDigest(request2, op);
  const detail = [
    "Terminale diretto del server \xB7 permessi dell\u2019utente di sistema",
    root,
    cwd,
    resolved.file,
    JSON.stringify(op.args),
    timeoutMs + " ms",
    binding.directoryIdentity,
    cwdIdentity,
    exeIdentity,
    gitId ?? "",
    digest3
  ].join("\n");
  if (!await request2.approve({
    kind: "command",
    requiresExplicitApproval: true,
    title: "Esegui sul server \xB7 " + op.executable,
    detail,
    targetId: request2.target.id,
    workspace: request2.workspace ?? ".",
    digest: sha256(detail),
    serverCommandDigest: digest3,
    ...gitId && { verifiedGitDirectory: true }
  }))
    return { ok: false, denied: true, output: "Comando sul server non autorizzato.", evidence: [] };
  const scoped = await lstat6("/run/user/" + process.getuid() + "/bus").then((s) => s.isSocket(), () => false) && await access2("/usr/bin/systemd-run", constants4.X_OK).then(() => true, () => false);
  const unit = "yed1z-command-" + randomUUID4() + ".scope";
  const prefix = scoped ? [
    "/usr/bin/systemd-run",
    "--user",
    "--scope",
    "--quiet",
    "--expand-environment=no",
    "--unit=" + unit,
    "--property=RuntimeMaxSec=" + (Math.ceil(timeoutMs / 1e3) + 5),
    "--"
  ] : [];
  let before;
  try {
    await check3();
    if (op.observeChanges) {
      before = await snapshot(request2, root, cwd, cwdIdentity);
      await check3();
    }
  } catch (error2) {
    const code = error2?.code;
    if (request2.signal.aborted || !["ENOENT", "ENOTDIR", "WORKSPACE_CHANGED"].includes(code ?? "")) throw error2;
    return {
      ok: false,
      output: "Comando non avviato. La cartella o il programma \xE8 cambiato dopo la conferma.",
      evidence: [],
      data: { notStarted: true, reason: "preparation_failed" }
    };
  }
  let observed, stopped = false;
  try {
    observed = await runProcess([...prefix, resolved.candidate, ...op.args], {
      cwd,
      timeoutMs,
      signal: request2.signal,
      userSystemd: true,
      directServerPath: search,
      passFiles: [],
      onProcess: request2.recordProcess
    });
  } finally {
    if (scoped) stopped = await stopProcessScope(unit);
  }
  const output2 = cleanServerOutput(observed.output);
  const terminal = terminalReceipt([op.executable, ...op.args], cwd, output2, observed.truncated, observed.exitCode);
  const evidence = {
    ...observed,
    output: void 0,
    kind: "process",
    targetId: request2.target.id,
    workspace: request2.workspace ?? ".",
    operationId: request2.operationId,
    terminal,
    ...stopped && (observed.timedOut || observed.cancelled) && { serverStopConfirmed: true }
  };
  const data = { serverExecution: binding.mode, visibility: { hostProcessesVisible: true } };
  const result2 = { ok: observed.ok, output: output2, exitCode: observed.exitCode, evidence: [evidence], data: { ...data, fileChangesUnavailable: true } };
  if (!before || observed.cancelled || observed.timedOut) return result2;
  const after = await snapshot(request2, root, cwd, cwdIdentity);
  if (after) {
    const prefix2 = path6.relative(root, cwd);
    const all = compareFileSnapshots(before, after).map((change) => ({ ...change, path: path6.join(prefix2, change.path) }));
    let bytes = 0;
    const fileChanges = all.filter(isFileObservation).slice(0, 256).filter((change) => (bytes += Buffer.byteLength(change.path)) <= 128e3);
    result2.changedFiles = fileChanges.map((change) => change.path);
    result2.data = { ...data, fileChanges, ...(prefix2 || all.length > fileChanges.length) && { fileChangesTruncated: true } };
  }
  return result2;
}

// src/execution/runner-capabilities.ts
var adminExplorerCapability = "admin-explorer-read-v1";
var fileReservationCapability = "file-reservations-v1";
var fileTrashCapability = "bounded-file-trash-v1";
var fileInspectionCapability = "inspect-file-sha256-v1";

// src/execution/approval-window.ts
var CHAT_APPROVAL_MS = 60 * 6e4;
var RUNNER_APPROVAL_MS = CHAT_APPROVAL_MS + 6e4;
var LEGACY_REMOTE_APPROVAL_MS = 3e5 - 3e4;
var APPROVAL_CAPABILITY = "approval-window-v1";

// src/execution/types.ts
function isWorkspaceMutation(kind) {
  return [
    "prepare",
    "download",
    "create-directory",
    "write",
    "receive-asset",
    "receive-upload",
    "command",
    "process",
    "verify",
    "deploy",
    "git-sync",
    "trash-workbench-entry",
    "restart-service",
    "worktree-prepare",
    "worktree-promote",
    "worktree-remove",
    "worktree-candidate",
    "worktree-prepare-writer",
    "worktree-capture-writer",
    "worktree-integrate-writer"
  ].includes(kind);
}
function isInfrastructureOperation(operation) {
  return operation.kind === "inspect-infrastructure" || operation.kind === "restart-service";
}
function validOperationId(value2) {
  return typeof value2 === "string" && /^[a-zA-Z0-9_-]{1,120}$/u.test(value2);
}

// src/execution/infrastructure.ts
import path7 from "node:path";
import { realpath as realpath7 } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";

// src/execution/infra-probes.ts
init_local_telemetry();
import cp from "node:child_process";
import fs from "node:fs";
import os2 from "node:os";

// src/execution/infra-rpc.ts
import { request } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
var invalid = () => new Error("Invalid RPC health response.");
var Unavailable = class extends Error {
  reason;
  constructor(code) {
    super();
    this.reason = code === -32601 ? "unsupported" : "unavailable";
  }
};
function quantity(value2) {
  if (typeof value2 !== "string" || !/^0x(?:0|[1-9A-Fa-f][0-9A-Fa-f]{0,13})$/u.test(value2) || !Number.isSafeInteger(Number(value2))) throw invalid();
  return Number(value2);
}
function syncProgress(value2) {
  if (value2 === false) return false;
  if (!value2 || typeof value2 !== "object" || Array.isArray(value2)) throw invalid();
  const row = value2;
  return { startingBlock: quantity(row.startingBlock), currentBlock: quantity(row.currentBlock), highestBlock: quantity(row.highestBlock) };
}
async function call(port, method, id, signal) {
  signal.throwIfAborted();
  const response = await new Promise((resolve, reject) => {
    const req = request({
      host: "127.0.0.1",
      port,
      path: "/",
      method: "POST",
      agent: false,
      signal,
      maxHeaderSize: 8192,
      headers: { "Content-Type": "application/json", Accept: "application/json" }
    }, resolve);
    req.once("error", (error2) => reject(["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT"].includes(error2.code ?? "") ? new Unavailable() : invalid()));
    req.once("upgrade", (_, socket) => {
      socket.destroy();
      reject(invalid());
    });
    req.end(JSON.stringify({ jsonrpc: "2.0", id, method, params: [] }));
  });
  const chunks = [];
  let size = 0;
  try {
    if (response.statusCode && response.statusCode >= 400 && response.statusCode < 600) throw new Unavailable();
    if (response.statusCode !== 200 || response.headers["content-encoding"]) throw invalid();
    for await (const chunk of response) {
      size += chunk.length;
      if (size > 16 * 1024) throw invalid();
      chunks.push(chunk);
    }
  } finally {
    response.destroy();
  }
  const row = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  if (row?.jsonrpc !== "2.0" || row.id !== id || Object.hasOwn(row, "result") === Object.hasOwn(row, "error")) throw invalid();
  if (Object.hasOwn(row, "error")) {
    if (!Number.isSafeInteger(row.error?.code) || typeof row.error?.message !== "string") throw invalid();
    throw new Unavailable(row.error.code);
  }
  return row.result;
}
async function collectRpcHealth(target, signal) {
  const { port, chainId: expectedChainId } = target;
  if (!Number.isInteger(port) || port < 1 || port > 65535 || expectedChainId !== void 0 && (!Number.isSafeInteger(expectedChainId) || expectedChainId < 0)) throw new Error("Invalid RPC registration.");
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(6e3)]);
  const unavailable2 = {};
  async function optional(method, id, parse) {
    const attempt = AbortSignal.any([deadline, AbortSignal.timeout(1200)]);
    try {
      return parse(await call(port, method, id, attempt));
    } catch (error2) {
      deadline.throwIfAborted();
      if (!(error2 instanceof Unavailable) && !attempt.aborted) throw error2;
      unavailable2[method] = error2 instanceof Unavailable ? error2.reason : "timeout";
      return null;
    }
  }
  try {
    const chainId = quantity(await call(port, "eth_chainId", 1, deadline));
    const firstBlock = quantity(await call(port, "eth_blockNumber", 2, deadline));
    const start = performance.now();
    const syncing = await optional("eth_syncing", 3, syncProgress);
    const peerCount = await optional("net_peerCount", 4, quantity);
    await delay(Math.max(0, 1200 - (performance.now() - start)), void 0, { signal: deadline });
    const blockNumber = quantity(await call(port, "eth_blockNumber", 5, deadline));
    return {
      chainId,
      ...expectedChainId === void 0 ? {} : { expectedChainId, chainMatches: chainId === expectedChainId },
      blockNumber,
      syncing,
      peerCount,
      ...Object.keys(unavailable2).length ? { unavailable: unavailable2 } : {},
      headSample: { firstBlock, delta: blockNumber - firstBlock, elapsedMs: Math.round(performance.now() - start) }
    };
  } catch {
    signal.throwIfAborted();
    throw new Error(deadline.aborted ? "RPC health check timed out." : "RPC health check unavailable or invalid.");
  }
}

// src/execution/infrastructure-policy.ts
import { createHash as createHash4 } from "node:crypto";
var infrastructureReads = [
  "system_info",
  "disk_usage",
  "process_list",
  "network_status",
  "container_status",
  "service_status",
  "service_logs",
  "rpc_health",
  "infra_read_file"
];
var serviceUnit = /^[A-Za-z0-9][A-Za-z0-9_.@-]{0,117}\.service$/u;
var alias = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/u;
function check(condition) {
  if (!condition) throw Object.assign(new Error("Configurazione o richiesta di infrastruttura non autorizzata."), { code: "INFRA_POLICY", effectDispatched: false });
}
function fields(value2, allowed) {
  check(value2 && typeof value2 === "object" && !Array.isArray(value2) && Object.getPrototypeOf(value2) === Object.prototype);
  check(Object.keys(value2).every((key) => allowed.includes(key)));
}
function entries(value2) {
  if (value2 === void 0) return [];
  check(value2 && typeof value2 === "object" && !Array.isArray(value2) && Object.getPrototypeOf(value2) === Object.prototype);
  const list = Object.entries(value2);
  check(list.length <= 64 && list.every(([key]) => alias.test(key) && !Object.hasOwn(Object.prototype, key)));
  return list;
}
function validateInfrastructurePolicy(policy) {
  fields(policy, ["readers", "services", "rpc", "files"]);
  for (const [, reads] of entries(policy.readers))
    check(Array.isArray(reads) && reads.length <= infrastructureReads.length && reads.every((read) => infrastructureReads.includes(read)));
  const units = /* @__PURE__ */ new Set();
  for (const [, service] of entries(policy.services)) {
    fields(service, ["unit", "user", "restart", "automatic"]);
    check(typeof service.unit === "string" && serviceUnit.test(service.unit) && !service.unit.includes("..") && !service.unit.includes("@."));
    for (const flag of [service.user, service.restart, service.automatic]) check(flag === void 0 || typeof flag === "boolean");
    check(!service.automatic || service.restart === true);
    const id = String(!!service.user) + "/" + service.unit;
    check(!units.has(id));
    units.add(id);
  }
  for (const [, endpoint2] of entries(policy.rpc)) {
    fields(endpoint2, ["port", "chainId"]);
    check(Number.isInteger(endpoint2.port) && endpoint2.port > 0 && endpoint2.port <= 65535);
    check(endpoint2.chainId === void 0 || Number.isSafeInteger(endpoint2.chainId) && endpoint2.chainId > 0);
  }
  for (const [, file] of entries(policy.files)) {
    fields(file, ["path", "sha256"]);
    check(typeof file.sha256 === "string" && /^[a-f0-9]{64}$/u.test(file.sha256));
    check(typeof file.path === "string" && file.path.length <= 1024 && /^\/(?:etc|srv|opt|mnt|var\/lib|usr\/local\/etc|home)\/[A-Za-z0-9_.\/-]+$/u.test(file.path) && file.path.split("/").slice(1).every((segment) => alias.test(segment) && !/(?:secret|token|password|credential|shadow|passwd|private|keytab|\.key$|\.pem$)/iu.test(segment)));
  }
}
function infrastructurePolicyDigest(policy) {
  if (policy === void 0) return "";
  validateInfrastructurePolicy(policy);
  return createHash4("sha256").update(JSON.stringify(policy, (_, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, v[key]])) : v)).digest("hex");
}
function resourceNames(policy, tool) {
  switch (tool) {
    case "service_restart":
      return entries(policy.services).filter(([, s]) => s.restart === true).map(([name]) => name);
    case "service_status":
    case "service_logs":
      return Object.keys(policy.services ?? {});
    case "rpc_health":
      return Object.keys(policy.rpc ?? {});
    case "infra_read_file":
      return Object.keys(policy.files ?? {});
    default:
      return void 0;
  }
}
function requireInfrastructureOperation(operation, policy) {
  check(policy);
  validateInfrastructurePolicy(policy);
  const restart = operation.kind === "restart-service";
  fields(operation, restart ? ["kind", "resource"] : ["kind", "tool", "resource"]);
  check(restart || operation.kind === "inspect-infrastructure" && infrastructureReads.includes(operation.tool));
  const resources = resourceNames(policy, restart ? "service_restart" : operation.tool);
  check(resources ? typeof operation.resource === "string" && resources.includes(operation.resource) : operation.resource === void 0);
  return policy;
}

// src/execution/infra-probes.ts
async function run(binary, args, signal) {
  signal.throwIfAborted();
  if (process.platform !== "linux") throw new Error("Linux diagnostic unavailable.");
  const env = { PATH: "/usr/bin:/bin", LC_ALL: "C" };
  if (args.includes("--user") && process.getuid) env.XDG_RUNTIME_DIR = "/run/user/" + process.getuid();
  return new Promise((resolve, reject) => {
    cp.execFile("/usr/bin/" + binary, args, {
      cwd: "/",
      env,
      signal,
      encoding: "utf8",
      timeout: 3500,
      maxBuffer: 256 * 1024,
      killSignal: "SIGKILL",
      shell: false
    }, (err, stdout) => err ? reject(Object.assign(new Error("Host diagnostic unavailable."), { code: err.code })) : resolve(stdout)).stdin?.end();
  });
}
async function systemInfo(signal) {
  const [amd, csv] = await Promise.all([gpuSysfs(), run("nvidia-smi", [
    "--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total",
    "--format=csv,noheader,nounits"
  ], signal).catch(() => "")]);
  const nvidia2 = csv.split("\n").slice(0, 16).flatMap((line) => {
    const [name, ...values] = line.split(",").map((value2) => value2.trim());
    if (!/^[\w .()+/-]{1,96}$/u.test(name) || values.length !== 4) return [];
    const [utilization, temperatureC, memoryUsedBytes, memoryTotalBytes] = values.map((value2, i) => /^\d{1,9}$/u.test(value2) ? Number(value2) * (i < 2 ? 1 : 1024 ** 2) : void 0);
    return [{ name, vendor: "nvidia", utilization, temperatureC, memoryUsedBytes, memoryTotalBytes }];
  });
  const cpu = os2.cpus(), gpus = [...amd, ...nvidia2];
  return {
    os: { platform: os2.platform(), release: os2.release().slice(0, 96), arch: os2.arch() },
    uptimeSeconds: Math.floor(os2.uptime()),
    cpu: { model: cpu[0]?.model.slice(0, 120), logicalCores: cpu.length, loadAverage: os2.loadavg() },
    memory: { totalBytes: os2.totalmem(), freeBytes: os2.freemem() },
    gpus,
    gpuSensorAvailable: gpus.length > 0
  };
}
function localMounts(table) {
  const mounts = /* @__PURE__ */ new Map();
  for (const line of table.split("\n")) {
    const [record, fields2] = line.split(" - ", 2);
    const point = record.split(" ", 6)[4], type = fields2?.split(" ", 1)[0];
    if (!/^(?:ext[234]|xfs|btrfs|zfs|f2fs|vfat|exfat|ntfs3)$/u.test(type)) continue;
    if (!/^\/(?:home|var|boot|usr|opt|data|storage|(?:mnt|srv)(?:\/[A-Za-z0-9][A-Za-z0-9_-]{0,62})?)$/u.test(point)) continue;
    if (!/(secret|private|credential|token|key|password)/iu.test(point)) mounts.set(point, type);
  }
  return mounts;
}
async function usage(path23) {
  const { blocks, bsize, bfree, bavail } = await fs.promises.statfs(path23);
  return { totalBytes: blocks * bsize, usedBytes: (blocks - bfree) * bsize, availableBytes: bavail * bsize };
}
async function diskUsage(root, signal) {
  const [system, workspace] = await Promise.all([usage("/"), usage(root)]);
  let table = "", truncated = false;
  signal.throwIfAborted();
  try {
    for await (const chunk of fs.createReadStream("/proc/self/mountinfo", { signal, encoding: "utf8" })) {
      if (table.length + chunk.length > 512 * 1024) {
        truncated = true;
        break;
      }
      table += chunk;
    }
  } catch {
    truncated = true;
  }
  signal.throwIfAborted();
  const points = [...localMounts(table)];
  const mounts = await Promise.all(points.slice(0, 32).map(async ([mountpoint, filesystem]) => ({
    mountpoint,
    filesystem,
    ...await usage(mountpoint).catch(() => ({ available: false }))
  })));
  return { root: system, workspace, mounts, scope: "selectedLocalMounts", truncated: truncated || points.length > mounts.length };
}
async function processList(signal) {
  const stdout = await run("ps", ["-eo", "pid=,ppid=,state=,pcpu=,rss=,comm=", "--sort=-rss"], signal);
  const rows = stdout.trim().split("\n").filter(Boolean);
  const processes = rows.slice(0, 32).flatMap((row) => {
    const match = /^\s*(\d+)\s+(\d+)\s+([A-Zt])\s+(\d+(?:\.\d+)?)\s+(\d+)\s+(.+)$/u.exec(row);
    if (!match) return [];
    const [, pid, parentPid, state, cpu, rss, name] = match;
    return [{
      pid: Number(pid),
      parentPid: Number(parentPid),
      state,
      cpuPercent: Number(cpu),
      residentBytes: Number(rss) * 1024,
      name: /^[\w.+:-]{1,16}$/u.test(name) ? name : void 0
    }];
  });
  return { processes, order: "residentBytesDescending", truncated: rows.length > processes.length };
}
async function networkStatus(signal) {
  const addresses = os2.networkInterfaces();
  const links = await fs.promises.readdir("/sys/class/net").catch(() => []);
  const names = [.../* @__PURE__ */ new Set([...Object.keys(addresses), ...links])];
  const selected = names.filter((name) => /^[\w][\w.:@-]{0,31}$/u.test(name)).slice(0, 32);
  const interfaces = await Promise.all(selected.map(async (name) => {
    const rows = Object.hasOwn(addresses, name) ? addresses[name] ?? [] : [];
    const state = (await fs.promises.readFile("/sys/class/net/" + name + "/operstate", { encoding: "utf8", signal }).catch(() => "")).trim();
    return {
      name,
      state: /^(?:up|down|lowerlayerdown|dormant|notpresent|testing|unknown)$/u.test(state) ? state : void 0,
      internal: rows[0]?.internal,
      ipv4: rows.filter((item) => item.family === "IPv4").length,
      ipv6: rows.filter((item) => item.family === "IPv6").length
    };
  }));
  return { interfaces, truncated: names.length > interfaces.length };
}
async function containerStatus(signal) {
  const socket = "/var/run/docker.sock";
  let stdout;
  try {
    stdout = await run("docker", [
      "--config",
      "/proc/self",
      "--host",
      "unix://" + socket,
      "ps",
      "--last=33",
      "--format",
      "{{.ID}}	{{.Names}}	{{.State}}"
    ], signal);
  } catch (error2) {
    signal.throwIfAborted();
    const code = error2?.code;
    if (code === "ENOENT") return { engine: "docker", available: false, containers: null, reason: "docker_cli_missing" };
    if (typeof code === "number" && code !== 0) {
      const missing = await fs.promises.stat(socket).then(() => false, (err) => err.code === "ENOENT");
      if (missing) return { engine: "docker", available: false, containers: null, reason: "docker_socket_missing" };
    }
    throw error2;
  }
  const rows = stdout.trim().split("\n").filter(Boolean);
  const containers = rows.slice(0, 32).flatMap((row) => {
    const [id, name, state] = row.split("	");
    if (!/^[0-9a-f]{12}$/u.test(id) || !/^(?:created|restarting|running|removing|paused|exited|dead)$/u.test(state)) return [];
    return [{ id, name: /^[\w.-]{1,64}$/u.test(name) ? name : void 0, state }];
  });
  return { engine: "docker", containers, truncated: rows.length > containers.length };
}
var stateFields = ["LoadState", "ActiveState", "SubState", "UnitFileState", "Result"];
var counters = ["MainPID", "NRestarts", "MemoryCurrent", "TasksCurrent", "CPUUsageNSec"];
async function serviceStatus(unit, mode, signal) {
  const stdout = await run("systemctl", [
    ...mode,
    "--no-pager",
    "--no-ask-password",
    "show",
    "--property=" + [...stateFields, ...counters].join(","),
    "--",
    unit
  ], signal);
  const status = {};
  for (const line of stdout.split("\n")) {
    const [field, value2] = line.split("=");
    if (value2 && stateFields.includes(field) && /^[a-z-]{1,40}$/u.test(value2)) status[field] = value2;
    if (counters.includes(field) && /^\d+$/u.test(value2) && Number.isSafeInteger(Number(value2))) status[field] = Number(value2);
  }
  if (!status.ActiveState || !status.LoadState) throw new Error("Service metadata unavailable.");
  return status;
}
async function serviceLogs(unit, mode, signal) {
  const stdout = await run("journalctl", [
    ...mode,
    "--no-pager",
    "--quiet",
    "--unit=" + unit,
    "--since=-1h",
    "--lines=100",
    "--output=json",
    "--output-fields=PRIORITY"
  ], signal);
  const priorities = ["emergency", "alert", "critical", "error", "warning", "notice", "info", "debug"];
  const counts = {};
  const rows = stdout.split("\n").filter(Boolean);
  for (const line of rows) {
    const priority = JSON.parse(line)?.PRIORITY;
    const key = typeof priority === "string" && /^[0-7]$/u.test(priority) ? priorities[Number(priority)] : "unknown";
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return { windowSeconds: 3600, entries: rows.length, limitReached: rows.length === 100, counts };
}
async function collectInfrastructure(tool, resource, policy, root, signal) {
  signal.throwIfAborted();
  requireInfrastructureOperation({ kind: "inspect-infrastructure", tool, resource }, policy);
  if (tool === "rpc_health") return collectRpcHealth(policy.rpc[resource], signal);
  try {
    let result2;
    switch (tool) {
      case "system_info":
        result2 = await systemInfo(signal);
        break;
      case "disk_usage":
        result2 = await diskUsage(root, signal);
        break;
      case "process_list":
        result2 = await processList(signal);
        break;
      case "network_status":
        result2 = await networkStatus(signal);
        break;
      case "container_status":
        result2 = await containerStatus(signal);
        break;
      case "service_status":
      case "service_logs": {
        const { unit, user } = policy.services[resource];
        const probe = tool === "service_status" ? serviceStatus : serviceLogs;
        result2 = await probe(unit, user ? ["--user"] : [], signal);
        break;
      }
      default:
        throw new Error("Unknown diagnostic.");
    }
    signal.throwIfAborted();
    return result2;
  } catch {
    signal.throwIfAborted();
    throw new Error("Host diagnostic unavailable.");
  }
}

// src/execution/infrastructure-file.ts
import { constants as constants5 } from "node:fs";
import { open as open4, realpath as realpath6 } from "node:fs/promises";
import { createHash as createHash5 } from "node:crypto";
async function readInfrastructureFile(resource, policy, signal) {
  requireInfrastructureOperation({ kind: "inspect-infrastructure", tool: "infra_read_file", resource }, policy);
  const file = policy.files[resource];
  signal.throwIfAborted();
  try {
    if (await realpath6(file.path) !== file.path) throw new Error();
    const handle = await open4(file.path, constants5.O_RDONLY | constants5.O_NOFOLLOW | constants5.O_NONBLOCK);
    try {
      const stat2 = await handle.stat();
      const limit = 16 * 1024;
      if (!stat2.isFile() || stat2.nlink !== 1 || stat2.size > limit || await realpath6("/proc/self/fd/" + handle.fd) !== file.path) throw new Error();
      const bytes = Buffer.alloc(limit + 1);
      const { bytesRead } = await handle.read(bytes);
      if (bytesRead !== stat2.size) throw new Error();
      const body = bytes.subarray(0, bytesRead);
      if (createHash5("sha256").update(body).digest("hex") !== file.sha256) throw new Error();
      const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body);
      if (/[\0-\x08\x0b-\x1f\x7f]|(?:secret|token|password|credential|private.key|authorization|api[_-]?key)\b/iu.test(text) || visibleToolText(text) !== text) throw new Error();
      signal.throwIfAborted();
      return { resource, text, verified: true };
    } finally {
      await handle.close();
    }
  } catch {
    signal.throwIfAborted();
    throw new Error("File infrastruttura non disponibile o modificato. Verifica la versione autorizzata.");
  }
}

// src/execution/infrastructure.ts
var maxOutput = 64e3;
function infrastructureAgreement(target) {
  const policy = infrastructurePolicyDigest(target.infrastructure);
  if (!policy || !target.id || !target.nodeId || !path7.isAbsolute(target.workspaceRoot))
    throw Object.assign(new Error("Infrastructure policy unavailable on this target."), { code: "INFRA_POLICY", effectDispatched: false });
  return sha256(JSON.stringify([target.id, target.nodeId, target.workspaceRoot, target.infrastructureServerId, policy]));
}
function restartApproval({ target, workspace = "." }, operation) {
  const service = requireInfrastructureOperation(operation, target.infrastructure).services[operation.resource];
  const detail = [
    `Target: ${target.id}`,
    `Workspace: ${JSON.stringify(workspace)}`,
    `Service: ${operation.resource}`,
    `Restart: ${service.unit} (${service.user ? "user" : "system"})`
  ].join("\n");
  return {
    kind: "command",
    title: `Riavvia servizio \xB7 ${operation.resource}`,
    detail,
    digest: sha256(detail),
    targetId: target.id,
    workspace,
    ...service.automatic === true ? {} : { requiresExplicitApproval: true }
  };
}
function receipt({ target, workspace = ".", operationId }, operation, startedAt, finishedAt, observation2, process2) {
  const restart = operation.kind === "restart-service";
  const denied2 = restart && !process2;
  const uncertain = process2 && (process2.exitCode !== 0 || process2.timedOut || process2.cancelled);
  const data = restart ? { service: operation.resource, status: denied2 ? "denied" : uncertain ? "uncertain" : "restarted" } : observation2;
  const output2 = JSON.stringify(data);
  if (!data || typeof data !== "object" || Array.isArray(data) || Buffer.byteLength(output2) > maxOutput)
    throw new Error("Invalid or oversized infrastructure observation.");
  if (!restart && operation.tool === "infra_read_file") {
    const { text } = data;
    const file = target.infrastructure?.files?.[operation.resource];
    if (typeof text !== "string" || sha256(text) !== file?.sha256 || !isDeepStrictEqual(data, { resource: operation.resource, text, verified: true }))
      throw new Error("Infrastructure file receipt does not match the authorized version.");
  }
  const evidence = {
    kind: restart ? "command" : operation.tool,
    targetId: target.id,
    workspace,
    startedAt,
    finishedAt,
    infrastructure: operation,
    outputSha256: sha256(output2),
    ...operationId && { operationId },
    ...process2 && { exitCode: process2.exitCode, timedOut: process2.timedOut, cancelled: process2.cancelled },
    ...uncertain && { uncertain: true }
  };
  return { ok: !uncertain && !denied2, output: output2, data, evidence: [evidence], ...denied2 && { denied: true }, ...process2 && { exitCode: process2.exitCode } };
}
async function verifiedWorkspace({ target, workspace }) {
  try {
    const root = await workspaceRoot(target.workspaceRoot, workspace);
    if (target.runnerStateDirectory) {
      const journal = await realpath7(target.runnerStateDirectory).catch(() => path7.resolve(target.runnerStateDirectory));
      if (root === journal || root.startsWith(journal + path7.sep)) throw new Error();
    }
    return root;
  } catch {
    throw new Error("Infrastructure workspace unavailable.");
  }
}
async function executeInfrastructure(request2, operation) {
  const { target, signal } = request2;
  signal.throwIfAborted();
  const policy = requireInfrastructureOperation(operation, target.infrastructure);
  const binding = infrastructureAgreement(target);
  const startedAt = (/* @__PURE__ */ new Date()).toISOString();
  if (operation.kind === "inspect-infrastructure") {
    await request2.assertReadable?.();
    const root2 = await verifiedWorkspace(request2);
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(15e3)]);
    let data;
    try {
      data = operation.tool === "infra_read_file" ? await readInfrastructureFile(operation.resource, policy, deadline) : await collectInfrastructure(operation.tool, operation.resource, policy, root2, deadline);
      deadline.throwIfAborted();
    } catch {
      signal.throwIfAborted();
      throw new Error(deadline.aborted ? "Infrastructure observation timed out." : "Infrastructure observation unavailable.");
    }
    await request2.assertReadable?.();
    signal.throwIfAborted();
    if (binding !== infrastructureAgreement(target)) throw new Error("Infrastructure policy changed during observation.");
    return receipt(request2, operation, startedAt, (/* @__PURE__ */ new Date()).toISOString(), data);
  }
  if (!request2.recordProcess || !request2.assertWritable || !validOperationId(request2.operationId))
    throw new Error("Service restart requires a durable runner operation.");
  await request2.assertWritable();
  const root = await verifiedWorkspace(request2);
  const approval2 = restartApproval(request2, operation);
  const allowed = await request2.approve(approval2);
  signal.throwIfAborted();
  if (allowed !== true) return receipt(request2, operation, startedAt, (/* @__PURE__ */ new Date()).toISOString(), void 0);
  await request2.assertWritable();
  if (root !== await verifiedWorkspace(request2) || binding !== infrastructureAgreement(target) || !isDeepStrictEqual(approval2, restartApproval(request2, operation))) throw new Error("Service restart authorization changed.");
  signal.throwIfAborted();
  const service = policy.services[operation.resource];
  const argv = ["/usr/bin/systemctl", ...service.user ? ["--user"] : [], "--no-ask-password", "--no-pager", "restart", "--", service.unit];
  try {
    const observed = await runProcess(argv, { cwd: "/", signal, timeoutMs: 3e4, userSystemd: service.user, onProcess: request2.recordProcess });
    return receipt(request2, operation, observed.startedAt, observed.finishedAt, void 0, observed);
  } catch {
    throw Object.assign(new Error("Service restart outcome uncertain. Check the original receipt."), { code: "EXECUTION_UNCERTAIN" });
  }
}

// src/execution/infra-prerequisites.ts
import fs2 from "node:fs";
var prerequisites = {
  ps_missing: "/usr/bin/ps",
  docker_cli_missing: "/usr/bin/docker",
  docker_socket_missing: "/var/run/docker.sock",
  systemctl_missing: "/usr/bin/systemctl",
  journalctl_missing: "/usr/bin/journalctl"
};
function missingPrerequisites() {
  return Object.keys(prerequisites).filter((key) => {
    try {
      return !fs2.statSync(prerequisites[key], { throwIfNoEntry: false });
    } catch {
      return false;
    }
  });
}

// src/execution/runner.ts
import { readFile as readFile3 } from "node:fs/promises";
import { randomUUID as randomUUID9 } from "node:crypto";
import { isDeepStrictEqual as isDeepStrictEqual3 } from "node:util";
import { createInterface } from "node:readline";
import path22 from "node:path";
import os5 from "node:os";

// src/execution/text-matches.ts
function lineMatches(query, capacity) {
  const width = Math.max(600, query.length);
  const hits = [];
  let line = 1, carry = "", clipped = false, captured = false;
  function consume(chunk) {
    for (let start = 0; start < chunk.length && hits.length < capacity; ) {
      const end = chunk.indexOf("\n", start);
      if (!captured) {
        const text = carry + chunk.slice(start, end < 0 ? void 0 : end);
        const index = text.indexOf(query);
        if (index < 0) {
          if (end < 0) {
            const keep = width + query.length;
            clipped ||= text.length > keep;
            carry = text.slice(-keep);
          }
        } else {
          const context = Math.floor((width - query.length) / 2);
          let from = Math.max(0, Math.min(index - context, text.length - width));
          if (from && /[\uDC00-\uDFFF]/u.test(text[from])) from--;
          const rest = text.slice(from);
          if (end < 0 && rest.length <= width) {
            carry = rest;
            clipped ||= from > 0;
          } else {
            const last = width + (/[\uDC00-\uDFFF]/u.test(rest[width] ?? "") ? 1 : 0);
            hits.push({ line, text: (clipped || from ? "\u2026" : "") + rest.slice(0, last) + (rest.length > last ? "\u2026" : "") });
            captured = true;
          }
        }
      }
      if (end < 0) break;
      start = end + 1;
      line++;
      carry = "";
      clipped = captured = false;
    }
  }
  return { consume, finish: () => {
    consume("\n");
    return hits;
  } };
}

// src/execution/download.ts
import { lookup } from "node:dns/promises";
import { isIP as isIP3 } from "node:net";
import { createHash as createHash7, randomUUID as randomUUID5 } from "node:crypto";
import path9 from "node:path";
import { constants as constants7 } from "node:fs";
import { link, lstat as lstat8, open as open6, statfs as statfs2, unlink } from "node:fs/promises";
import timers from "node:timers/promises";

// src/adapters/vendor/providers/transport.ts
import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
var DENIED_HOSTS = /* @__PURE__ */ new Set(["metadata.google.internal", "metadata", "instance-data", "metadata.tencentyun.com"]);
var resolveAll = (hostname2) => dnsLookup(hostname2, { all: true, verbatim: true });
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
  const fields2 = right !== void 0 ? [...head, ...Array(8 - head.length - tail.length).fill("0"), ...tail] : head;
  return fields2.flatMap((field) => {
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
  return (hostname2, options, callback) => {
    const normalized = hostname2.toLowerCase().replace(/\.$/, "");
    let pending = cache.get(normalized);
    if (!pending) {
      pending = Promise.resolve().then(async () => {
        if (DENIED_HOSTS.has(normalized)) throw new Error("Reserved metadata hostname is not an inference endpoint.");
        const rows = await resolve(hostname2);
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
    }).catch((error2) => callback(error2 instanceof Error ? error2 : new Error("Endpoint DNS lookup failed."), "", 0));
  };
}
function pinnedFetch(input, init2 = {}, transport = {}) {
  const url = new URL(input);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return Promise.reject(new Error("Provider URL must use HTTP(S) without embedded credentials."));
  const hostname2 = url.hostname.replace(/^\[|\]$/g, "");
  try {
    if (DENIED_HOSTS.has(hostname2.toLowerCase().replace(/\.$/, ""))) throw new Error("Reserved metadata hostname is not an inference endpoint.");
    if (isIP(hostname2)) assertAllowedAddress(hostname2);
    init2.signal?.throwIfAborted();
  } catch (error2) {
    return Promise.reject(error2);
  }
  return new Promise((resolve, reject) => {
    const headers = new Headers(init2.headers);
    headers.set("host", url.host);
    headers.set("accept-encoding", "identity");
    headers.set("connection", "close");
    headers.delete("transfer-encoding");
    headers.set("content-length", String(Buffer.byteLength(init2.body ?? "")));
    const options = {
      method: init2.method ?? "GET",
      headers: Object.fromEntries(headers),
      agent: false,
      lookup: pinnedLookup(transport.resolve),
      signal: init2.signal,
      ...url.protocol === "https:" ? {
        servername: isIP(hostname2) ? void 0 : hostname2,
        ...transport.ca ? { ca: transport.ca } : {},
        rejectUnauthorized: true
      } : {}
    };
    const request2 = (url.protocol === "https:" ? httpsRequest : httpRequest)(url, options, (response) => {
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400 && init2.redirect !== "manual") {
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
          response.on("error", (error2) => decompressor.destroy(error2));
          decompressor.on("close", () => response.destroy());
          stream = response.pipe(decompressor);
          responseHeaders.delete("content-encoding");
          responseHeaders.delete("content-length");
        }
        if (status === 204 || status === 205 || init2.method === "HEAD") {
          response.resume();
          resolve(new Response(null, { status, statusText: response.statusMessage, headers: responseHeaders }));
        } else {
          const body = Readable.toWeb(stream, transport.boundedBody ? {
            strategy: { highWaterMark: 1024 * 1024, size: (chunk) => chunk.byteLength }
          } : void 0);
          resolve(new Response(body, { status, statusText: response.statusMessage, headers: responseHeaders }));
        }
      } catch (error2) {
        response.destroy();
        reject(error2);
      }
    });
    request2.on("error", reject);
    request2.end(init2.body ?? "");
  });
}

// src/public-web-fetch.ts
import { BlockList, isIP as isIP2 } from "node:net";

// src/shared/web-source.ts
function publicWebUrl(link4) {
  try {
    const url = new URL(link4);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port || url.href.length > 2e3) return;
    if (!url.hostname.includes(".") || /^\d[\d.]*$/u.test(url.hostname) || /\.(?:local|localhost|internal|lan)$/iu.test(url.hostname)) return;
    return url;
  } catch {
  }
}

// src/public-web-fetch.ts
var deniedV4 = new BlockList();
for (const [network2, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4]
]) deniedV4.addSubnet(network2, bits, "ipv4");
var globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
var deniedV6 = new BlockList();
for (const [network2, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]])
  deniedV6.addSubnet(network2, bits, "ipv6");
function isPublicDocumentAddress(address) {
  if (address.includes("%")) return false;
  const family = isIP2(address);
  return family === 4 ? !deniedV4.check(address, "ipv4") : family === 6 && globalV6.check(address, "ipv6") && !deniedV6.check(address, "ipv6");
}
function publicDocumentUrl(input) {
  const url = publicWebUrl(input);
  if (!url || url.protocol !== "https:" || isIP2(url.hostname.replace(/^\[|\]$/gu, ""))) return;
  const hostname2 = url.hostname.toLowerCase().replace(/\.$/u, "");
  if (/(?:^|\.)(?:localhost|local|internal|lan|home|home\.arpa)$/u.test(hostname2) || hostname2 === "metadata.tencentyun.com") return;
  if ([...url.searchParams.keys()].some((key) => /(?:token|secret|password|credential|api[-_]?key|authorization|signature)$/iu.test(key))) return;
  url.hash = "";
  return url;
}

// src/execution/file-inspection.ts
import { createHash as createHash6 } from "node:crypto";
import { constants as constants6 } from "node:fs";
import { lstat as lstat7, open as open5, realpath as realpath8 } from "node:fs/promises";
import path8 from "node:path";
var MAX_BYTES = 256 * 1024 ** 3;
var INSPECTION_DURATION_MS = 7 * 24 * 36e5;
var digest2 = /^[a-f0-9]{64}$/iu;
function observation(op, bytes, sha2562) {
  return { path: op.path, bytes, sha256: sha2562, ...op.sha256 !== void 0 && { matches: sha2562 === op.sha256.toLowerCase() } };
}
function unchanged(original, now2) {
  if (!now2.isFile() || now2.nlink !== 1n || original.dev !== now2.dev || original.ino !== now2.ino || original.size !== now2.size || original.ctimeNs !== now2.ctimeNs || original.mtimeNs !== now2.mtimeNs)
    throw new Error("File changed during SHA-256 verification.");
}
async function inspectFile(request2, workspace, op) {
  if (op.sha256 !== void 0 && (typeof op.sha256 !== "string" || !digest2.test(op.sha256)))
    throw new Error("Expected SHA-256 must consist of 64 hexadecimal digits.");
  const signal = AbortSignal.any([request2.signal, AbortSignal.timeout(INSPECTION_DURATION_MS)]);
  const check3 = async () => {
    signal.throwIfAborted();
    await request2.assertReadable?.();
    signal.throwIfAborted();
  };
  await check3();
  const file = await workspace.resolve(op.path);
  const projectRoot = workspace.root.replace(/\/\.git\/yed1z-worktrees\/run_[a-f0-9]{32}$/u, "");
  if (workbenchProtectedPath(projectRoot) || workbenchProtectedPath(op.path) || file !== path8.resolve(workspace.root, op.path))
    throw new Error("Protected workspace path.");
  const state = request2.target.runnerStateDirectory;
  if (state) {
    const journal = await realpath8(state).catch((error2) => {
      if (error2.code !== "ENOENT") throw error2;
      return path8.resolve(state);
    });
    if (file === journal || file.startsWith(journal + path8.sep)) throw new Error("The persistent runner journal is private.");
  }
  const original = await lstat7(file, { bigint: true });
  if (!original.isFile() || original.nlink !== 1n || original.size < 0n || original.size > BigInt(MAX_BYTES))
    throw new Error("Expected a regular file up to 256 GiB. Hard links are not allowed.");
  const bytes = Number(original.size);
  const handle = await open5(file, constants6.O_RDONLY | constants6.O_NONBLOCK | (constants6.O_NOFOLLOW ?? 0));
  try {
    unchanged(original, await handle.stat({ bigint: true }));
    const hash2 = createHash6("sha256"), buffer = Buffer.allocUnsafe(Math.min(bytes, 1024 ** 2));
    let offset = 0, nextProgress = 0;
    const progress = () => {
      request2.onEvent?.({ type: "execution", targetId: request2.target.id, kind: op.kind, message: `SHA-256 \xB7 ${offset} / ${bytes} byte` });
      nextProgress = performance.now() + 5e3;
      signal.throwIfAborted();
    };
    while (offset < bytes) {
      signal.throwIfAborted();
      if (performance.now() >= nextProgress) {
        if (offset > 0) await check3();
        unchanged(original, await handle.stat({ bigint: true }));
        progress();
      }
      const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, bytes - offset), offset);
      if (!bytesRead) throw new Error("File changed during SHA-256 verification.");
      hash2.update(buffer.subarray(0, bytesRead));
      offset += bytesRead;
    }
    await check3();
    if (await workspaceRoot(request2.target.workspaceRoot, request2.workspace) !== workspace.root || await workspace.resolve(op.path) !== file) throw new Error("Workspace changed during SHA-256 verification.");
    unchanged(original, await lstat7(file, { bigint: true }));
    unchanged(original, await handle.stat({ bigint: true }));
    progress();
    return observation(op, bytes, hash2.digest("hex"));
  } finally {
    await handle.close();
  }
}

// src/execution/download.ts
var DOWNLOAD_MAX_BYTES = 256 * 1024 ** 3;
var DOWNLOAD_DURATION_MS = 7 * 24 * 36e5;
var DOWNLOAD_FREE_RESERVE = 4 * 1024 ** 3;
var MiB = 1024 ** 2;
var consecutiveRetries = 6;
var maxRetries = 128;
var temporaryStatuses = /* @__PURE__ */ new Set([408, 429, 500, 502, 503, 504]);
var hex = /^[a-f0-9]{64}$/u;
var DownloadError = class extends Error {
  name = "DownloadError";
};
function check2(ok, message) {
  if (!ok) throw new DownloadError(message);
}
function coordinatorDownloads(target) {
  return target.kind === "local" && process.platform === "linux" && !target.workspaceSubdirectoriesOnly && target.workspaceDurableDownloads === true && !!target.workspaceDownloadHosts?.length;
}
function downloadPolicy(target) {
  const hosts = target.workspaceDownloadHosts;
  check2(
    Array.isArray(hosts) && hosts.length && hosts.length <= 32 && hosts.every((h) => typeof h === "string" && /^[a-z0-9.-]{3,253}$/u.test(h) && publicDocumentUrl("https://" + h)?.hostname === h),
    "Download non configurato per questa destinazione."
  );
  return sha256(JSON.stringify([target.id, target.workspaceRoot, [...hosts].sort()]));
}
function source(target, raw, redirect = false) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new DownloadError("URL di download non valido.");
  }
  check2(!url.username && !url.password && !url.port && url.protocol === "https:" && !url.hash && (redirect ? raw.length <= 16384 && publicDocumentUrl(url.origin) : !url.search && publicDocumentUrl(raw)) && target.workspaceDownloadHosts?.includes(url.hostname), "Origine HTTPS non autorizzata per i download di questo server.");
  return url;
}
function checkDownload(target, op) {
  check2(op.policyDigest === downloadPolicy(target), "Configurazione del download cambiata.");
  check2(typeof op.url === "string" && typeof op.path === "string" && op.path.length <= 2048 && !/[\x00-\x1f\x7f]/u.test(op.url + op.path) && !op.path.split("/").some((s) => !s || s.startsWith(".")) && relativePath(op.path) === op.path && !workbenchProtectedPath(op.path), "Percorso di download non valido.");
  check2(op.sha256 === void 0 || typeof op.sha256 === "string" && hex.test(op.sha256), "SHA-256 atteso non valido.");
  return source(target, op.url);
}
function downloadApproval(target, workspace, op) {
  const detail = [
    "Server " + target.id,
    "Cartella " + workspace,
    "Origine " + op.url,
    "Nuovo file " + op.path,
    "SHA-256 " + (op.sha256 ?? "calcolato al termine"),
    "Massimo 256 GiB. Il file non verr\xE0 eseguito."
  ].join("\n");
  return { kind: "write", targetId: target.id, workspace, title: "Scarica " + op.path, detail, digest: sha256(detail) };
}
async function resolvePublic(host) {
  const addresses = await lookup(host, { all: true, verbatim: true });
  check2(
    addresses.length && addresses.length <= 128 && addresses.every((a) => isIP3(a.address) === a.family && isPublicDocumentAddress(a.address)),
    "Il download richiede un indirizzo pubblico."
  );
  return addresses;
}
async function available(folder) {
  const disk = await statfs2(folder).catch(() => {
    throw new DownloadError("Impossibile verificare lo spazio disponibile.");
  });
  return disk.bavail * disk.bsize - DOWNLOAD_FREE_RESERVE;
}
function retryDelay(response, failures) {
  const backoff = 1e3 * 2 ** (failures - 1);
  if (!response || !temporaryStatuses.has(response.status)) return backoff;
  const after = response.headers.get("retry-after");
  if (!after) return backoff;
  const delay2 = /^\d+$/u.test(after) ? Number(after) * 1e3 : Date.parse(after) - Date.now();
  if (Number.isNaN(delay2)) return backoff;
  check2(delay2 <= DOWNLOAD_DURATION_MS, "La fonte richiede di attendere oltre la durata massima del download. Nessun file pubblicato.");
  return Math.max(backoff, delay2);
}
async function transfer(request2, op, handle, folder, send = pinnedFetch, durable) {
  const hash2 = createHash7("sha256");
  const lifetime = AbortSignal.any([request2.signal, AbortSignal.timeout(DOWNLOAD_DURATION_MS)]);
  const progress = (message) => request2.onEvent?.({ type: "execution", targetId: request2.target.id, kind: "download", message });
  const buffer = Buffer.allocUnsafe(512 * 1024);
  let bytes = 0, expected = op.sha256, total, lastEvent = 0;
  let validator, validatorHash;
  let used = 0, written = 0, saved = 0;
  if (durable) {
    const prefix = durable.prefix;
    check2(expected && prefix.bytes <= DOWNLOAD_MAX_BYTES && Number.isSafeInteger(prefix.bytes) && prefix.bytes >= 0 && (await handle.stat()).size >= prefix.bytes, "File parziale non valido.");
    while (bytes < prefix.bytes) {
      lifetime.throwIfAborted();
      const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, prefix.bytes - bytes), bytes);
      check2(bytesRead > 0, "File parziale incompleto.");
      hash2.update(buffer.subarray(0, bytesRead));
      bytes += bytesRead;
    }
    check2(hash2.copy().digest("hex") === prefix.sha256, "Impronta del file parziale non valida.");
    await handle.truncate(bytes);
    written = saved = bytes;
    total = prefix.total;
    validatorHash = prefix.validatorHash;
    if (bytes && bytes === total) {
      check2(prefix.sha256 === expected, "Impronta del file non valida.");
      return { bytes, sha256: expected, verified: true, beforeSha256: null };
    }
  }
  const persist = async () => {
    if (!durable || !written) return;
    await handle.sync();
    durable.save({ bytes: written, sha256: hash2.copy().digest("hex"), total, validatorHash });
    saved = written;
  };
  const flush = async () => {
    if (!used) return;
    const block = buffer.subarray(0, used);
    await handle.writeFile(block).catch(() => {
      throw new DownloadError("Scrittura sul disco non riuscita.");
    });
    hash2.update(block);
    written += used;
    used = 0;
    if (durable && (!saved || written - saved >= 16 * MiB)) await persist();
  };
  let retries = 0, failures = 0, checkpoint = 0, segments = 0, lastBytes = 0;
  for (; ; ) {
    lifetime.throwIfAborted();
    const idle = new AbortController();
    const signal = AbortSignal.any([lifetime, idle.signal]);
    const timer = setTimeout(() => idle.abort(), 9e4);
    let response;
    let delay2;
    try {
      let url = checkDownload(request2.target, op);
      for (let hop = 0; ; hop++) {
        response = await send(url, { signal, redirect: "manual", headers: {
          "User-Agent": "YED1Z-workspace",
          ...bytes ? { Range: "bytes=" + bytes + "-", ...validator?.url === url.href && { "If-Range": validator.etag } } : {}
        } }, { resolve: resolvePublic, boundedBody: true });
        timer.refresh();
        if (![301, 302, 303, 307, 308].includes(response.status)) break;
        const location = response.headers.get("location");
        check2(hop < 5 && location, "Troppi reindirizzamenti o indirizzo mancante.");
        const linked = url.hostname === "huggingface.co" && response.headers.get("x-linked-etag")?.replace(/^"|"$/gu, "");
        if (linked && hex.test(linked)) {
          check2(!expected || expected === linked, "SHA-256 della fonte diverso da quello richiesto.");
          expected = linked;
        }
        await response.body?.cancel();
        url = source(request2.target, new URL(location, url).href, true);
      }
      if (temporaryStatuses.has(response.status)) throw new Error("Temporary service error");
      check2(response.status === (bytes ? 206 : 200) && response.body, "Download non riuscito (HTTP " + response.status + ").");
      const length = response.headers.get("content-length");
      check2(length === null || /^\d+$/u.test(length), "Dimensione del download non valida.");
      const etag = response.headers.get("etag");
      let end;
      if (bytes) {
        const range = /^bytes (\d+)-(\d+)\/(\d+)$/u.exec(response.headers.get("content-range") ?? "");
        check2(
          range && Number(range[1]) === bytes && (total === void 0 || total === Number(range[3])) && (!validatorHash || !!etag && sha256(etag) === validatorHash) && (!validator || validator.etag === etag && (validator.url === url.href || expected)),
          "La fonte \xE8 cambiata durante la ripresa."
        );
        total = Number(range[3]);
        end = Number(range[2]) + 1;
        check2(
          end > bytes && end <= total && (length === null || Number(length) === end - bytes),
          "Intervallo di ripresa non valido. Nessun file pubblicato."
        );
      } else {
        end = total = length === null ? void 0 : Number(length);
        validator = etag && /^"[^"]+"$/u.test(etag) ? { url: url.href, etag } : void 0;
      }
      if (validator) validatorHash = sha256(validator.etag);
      const limit = Math.min(DOWNLOAD_MAX_BYTES, bytes - used + await available(folder));
      check2(
        limit > bytes && (total === void 0 || Number.isSafeInteger(total) && total > 0 && total <= limit),
        "File troppo grande, vuoto o spazio insufficiente. Sono riservati 4 GiB liberi."
      );
      const reserveThrough = (end2) => {
        const through2 = total ?? Math.min(limit, Math.max(end2, bytes + 64 * MiB));
        check2(
          !durable?.reserve || durable.reserve(through2, written),
          "Spazio insufficiente per i trasferimenti simultanei. Sono riservati 4 GiB liberi."
        );
        return through2;
      };
      let through = reserveThrough(bytes);
      let nextSpaceCheck = bytes + 64 * MiB;
      const reader = response.body.getReader();
      try {
        for (; ; ) {
          const { value: chunk, done } = await reader.read();
          if (done) break;
          timer.refresh();
          signal.throwIfAborted();
          check2(bytes + chunk.byteLength <= (end ?? limit), "La risposta supera la dimensione consentita.");
          if (bytes + chunk.byteLength > through || bytes >= nextSpaceCheck) {
            through = reserveThrough(bytes + chunk.byteLength);
            const pending = used + Math.min((total ?? limit) - bytes, 64 * MiB);
            check2(await available(folder) >= pending, "Spazio insufficiente. Sono riservati 4 GiB liberi.");
            nextSpaceCheck = bytes + 64 * MiB;
          }
          for (let offset = 0; offset < chunk.byteLength; ) {
            const length2 = Math.min(chunk.byteLength - offset, buffer.length - used);
            buffer.set(chunk.subarray(offset, offset + length2), used);
            used += length2;
            offset += length2;
            if (used === buffer.length) await flush();
          }
          bytes += chunk.byteLength;
          if (durable && !saved) await flush();
          const now2 = Date.now();
          if (now2 - lastEvent >= 15e3) {
            const rate = lastEvent ? (bytes - lastBytes) * 1e3 / (now2 - lastEvent) / MiB : 0;
            const pct = total ? 100 * bytes / total : 0;
            const progressText = pct < 0.1 && bytes ? "<0.1" : pct > 99.9 && total && bytes < total ? ">99.9" : pct.toFixed(1);
            progress("Download " + op.path + " \xB7 " + bytes + (total ? " / " + total : "") + " byte ricevuti" + (total ? " \xB7 " + progressText + "%" : "") + (rate ? " \xB7 " + rate.toFixed(2) + " MiB/s" : ""));
            lastEvent = now2;
            lastBytes = bytes;
          }
        }
      } finally {
        reader.releaseLock();
      }
      if (end !== void 0 && bytes !== end) throw new Error("Incomplete body");
      if (total && bytes < total) {
        check2(++segments <= 128 + Math.floor(bytes / MiB), "La fonte restituisce intervalli troppo piccoli. Nessun file pubblicato.");
        continue;
      }
      lifetime.throwIfAborted();
      await flush();
      if (durable) {
        total = bytes;
        await persist();
      }
      const digest3 = hash2.digest("hex");
      check2(bytes > 0 && (!expected || digest3 === expected), "File vuoto o SHA-256 non corrispondente. Nessun file pubblicato.");
      return { bytes, sha256: digest3, verified: !!expected, beforeSha256: null };
    } catch (error2) {
      if (error2 instanceof DownloadError) throw error2;
      lifetime.throwIfAborted();
      check2(!bytes || validator || expected, "Trasferimento interrotto senza una versione verificabile. Nessun file pubblicato.");
      if (bytes - checkpoint >= MiB) {
        failures = 0;
        checkpoint = bytes;
      }
      check2(
        ++failures <= consecutiveRetries && ++retries <= maxRetries,
        "Trasferimento interrotto" + (response && temporaryStatuses.has(response.status) ? " (HTTP " + response.status + ")" : "") + ". Tentativi di ripresa esauriti. Nessun file pubblicato."
      );
      delay2 = retryDelay(response, failures);
    } finally {
      clearTimeout(timer);
      await response?.body?.cancel().catch(() => {
      });
    }
    progress("Download " + op.path + " \xB7 nuovo tentativo tra " + Math.ceil(delay2 / 1e3) + " s \xB7 " + bytes + " byte ricevuti");
    await timers.setTimeout(delay2, void 0, { signal: lifetime });
  }
}
async function executeDownload(request2, workspace, op, send = pinnedFetch) {
  const startedAt = (/* @__PURE__ */ new Date()).toISOString();
  const relative = request2.workspace ?? ".";
  let publishing = false, cleanupFailed = false;
  let releaseStage;
  try {
    checkDownload(request2.target, op);
    check2(process.platform === "linux" && request2.target.kind === "local" && request2.operationId && request2.assertWritable && (relative === "." ? coordinatorDownloads(request2.target) && !!request2.downloadScope && op.path.includes("/") : path9.posix.normalize(relative) !== "." && !workbenchProtectedPath(relative)), "Scegli una sottocartella autorizzata sul server Linux.");
    const parent = path9.dirname(op.path);
    const folder = await workspace.resolve(parent);
    const directory = await open6(folder, constants7.O_DIRECTORY | constants7.O_NOFOLLOW | constants7.O_RDONLY);
    try {
      const identity2 = directoryIdentity(await directory.stat());
      const pinned = "/proc/self/fd/" + directory.fd;
      const destination = path9.join(pinned, path9.basename(op.path));
      const validate = async (allowExisting = false) => {
        request2.signal.throwIfAborted();
        await request2.assertWritable();
        check2(directoryIdentity(await lstat8(await workspace.resolve(parent))) === identity2, "Cartella di destinazione cambiata.");
        if (request2.downloadScope && !request2.target.workspaceSubdirectoriesOnly && request2.target.workspaceDurableDownloads) {
          const external = await lstat8(destination + ".part").catch((e) => {
            if (e.code !== "ENOENT") throw e;
          });
          check2(!external, "Esiste un parziale esterno .part. Controlla la crescita dei byte e la fonte prima di procedere. Nessun trasferimento duplicato.");
        }
        const existing2 = await lstat8(destination).catch((e) => {
          if (e.code !== "ENOENT") throw e;
          return void 0;
        });
        check2(
          !existing2 || allowExisting && !!request2.stageDownload && op.sha256 && existing2.isFile(),
          "Il file esiste gi\xE0. Scegli un nuovo nome."
        );
        return existing2;
      };
      await validate(true);
      const approved = await request2.approve(downloadApproval(request2.target, relative, op));
      request2.signal.throwIfAborted();
      if (!approved)
        return { ok: false, denied: true, output: "Download non autorizzato. Non ripetere la richiesta.", evidence: [] };
      const existing = await validate(true);
      request2.recordDownloadParent?.(identity2);
      if (existing && op.sha256) {
        const seen = await inspectFile(
          { ...request2, assertReadable: request2.assertWritable },
          workspace,
          { kind: "hash-file", path: op.path, sha256: op.sha256 }
        );
        check2(seen.matches && seen.bytes > 0, "File gi\xE0 presente con contenuto diverso. Nessuna sovrascrittura.");
        const output2 = "File gi\xE0 presente \xB7 " + op.path + " \xB7 " + seen.bytes + " byte \xB7 SHA-256 verificato " + seen.sha256;
        return {
          ok: true,
          output: output2,
          data: { bytes: seen.bytes, sha256: seen.sha256, beforeSha256: seen.sha256, verified: true, present: true },
          evidence: [{
            kind: "download",
            targetId: request2.target.id,
            workspace: relative,
            startedAt,
            finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
            outputSha256: sha256(output2)
          }]
        };
      }
      const stage = op.sha256 ? await request2.stageDownload?.(identity2, pinned) : void 0;
      releaseStage = stage?.release;
      const temp = stage?.file ?? path9.join(pinned, ".yed1z-download-" + randomUUID5());
      const handle = stage ? await open6(temp, constants7.O_RDONLY | constants7.O_NOFOLLOW | constants7.O_NONBLOCK) : await open6(temp, "wx", 384);
      try {
        const initial = await handle.stat();
        if (stage) {
          check2(initial.isFile() && initial.nlink === 1 && initial.size === stage.bytes && stage.bytes > 0 && stage.bytes <= DOWNLOAD_MAX_BYTES, "Parziale modificato.");
          const hash2 = createHash7("sha256");
          request2.signal.throwIfAborted();
          for await (const chunk of handle.createReadStream({ signal: request2.signal, autoClose: false, highWaterMark: MiB, end: stage.bytes - 1 }))
            hash2.update(chunk);
          check2(hash2.digest("hex") === op.sha256, "Impronta del file su disco non valida.");
          await stage.confirm();
        }
        const data = stage ? { bytes: stage.bytes, sha256: op.sha256, verified: true, beforeSha256: null } : await transfer(request2, op, handle, pinned, send);
        await handle.sync();
        await validate();
        const stat2 = await handle.stat(), entry = await lstat8(temp);
        check2(
          stat2.ino === entry.ino && stat2.dev === entry.dev && stat2.nlink === 1 && stat2.size === data.bytes && (!stage || initial.ctimeMs === stat2.ctimeMs && initial.mtimeMs === stat2.mtimeMs),
          "File temporaneo cambiato durante il download."
        );
        request2.signal.throwIfAborted();
        publishing = true;
        if (stage) stage.publish(destination);
        else await link(temp, destination);
        if (stage) await directory.sync();
        const output2 = "Scaricato " + op.path + " \xB7 " + data.bytes + " byte \xB7 SHA-256 " + data.sha256 + (data.verified ? " verificato" : " calcolato");
        return { ok: true, output: output2, data, changedFiles: [op.path], evidence: [{
          kind: "download",
          targetId: request2.target.id,
          workspace: relative,
          startedAt,
          finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
          outputSha256: sha256(output2)
        }] };
      } finally {
        await handle.close().catch(() => {
        });
        if (!stage || publishing) await unlink(temp).catch((error2) => {
          if (error2.code !== "ENOENT") {
            cleanupFailed = true;
            throw new Error("Pulizia del download temporaneo non confermata.");
          }
        });
      }
    } finally {
      await directory.close().catch(() => {
      });
    }
  } catch (error2) {
    if (cleanupFailed || publishing && error2?.code !== "EEXIST") throw error2;
    const output2 = request2.signal.aborted ? "Download interrotto prima della pubblicazione. Nessun file creato." : error2 instanceof DownloadError || error2?.name === "DownloadStageError" ? error2.message : error2?.code === "ENOENT" ? "Crea prima la cartella di destinazione." : "Download non riuscito. Verifica percorso, permessi e spazio libero.";
    return { ok: false, output: output2, evidence: [] };
  } finally {
    releaseStage?.();
  }
}

// src/execution/worktree.ts
import { createHash as createHash8 } from "node:crypto";
import { lstat as lstat9, mkdir as mkdir3, realpath as realpath9 } from "node:fs/promises";
import path10 from "node:path";

// src/execution/worktree-process.ts
import { AsyncLocalStorage } from "node:async_hooks";
var gitProcessRecorder = new AsyncLocalStorage();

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
    await lstat9(file);
    return true;
  } catch (error2) {
    if (error2.code === "ENOENT") return false;
    throw error2;
  }
}
async function repositoryIdentity(directory, signal) {
  const commonDir = (await gitOutput(directory, ["rev-parse", "--path-format=absolute", "--git-common-dir"], signal)).trim();
  return sha256(await realpath9(commonDir));
}
function worktreePath(sourceWorkspace = ".", runId) {
  assert(/^run_[a-f0-9]{32}$/u.test(runId), 400, "WORKTREE", "Identificatore del worktree non valido.");
  return path10.posix.join(sourceWorkspace, ".git", WORKTREE_DIRECTORY, runId);
}
async function identifyWorktree(target, sourceWorkspace, runId, signal) {
  assert(target.kind === "local", 409, "WORKTREE_TARGET", "I worktree gestiti richiedono un target Git locale.");
  const source2 = await workspaceRoot(target.workspaceRoot, sourceWorkspace);
  const top = (await gitOutput(source2, ["rev-parse", "--show-toplevel"], signal)).trim();
  assert(await realpath9(top) === source2, 409, "WORKTREE_ROOT", "Per un worktree usa la radice di un repository Git.");
  const commonDir = (await gitOutput(source2, ["rev-parse", "--path-format=absolute", "--git-common-dir"], signal)).trim();
  assert(await realpath9(commonDir) === path10.join(source2, ".git"), 409, "WORKTREE_ROOT", "Seleziona il checkout Git principale con metadata locali.");
  const baseCommit = (await gitOutput(source2, ["rev-parse", "--verify", "HEAD"], signal)).trim();
  assert(GIT_ID.test(baseCommit), 409, "WORKTREE_BASE", "Il repository richiede un commit di partenza.");
  const ref = await git(source2, ["symbolic-ref", "--quiet", "HEAD"], signal);
  const sourceRef = ref.ok && ref.output.trim().startsWith("refs/heads/") ? ref.output.trim() : void 0;
  return { workspace: worktreePath(sourceWorkspace, runId), baseCommit, sourceRef, sourceRepository: await repositoryIdentity(source2, signal), state: "preparing", createdAt: now() };
}
async function ensureWorktree(target, sourceWorkspace, info, runId, signal) {
  assert(info.workspace === worktreePath(sourceWorkspace, runId) && info.state !== "removed", 409, "WORKTREE", "Il worktree della missione non \xE8 disponibile.");
  const source2 = await workspaceRoot(target.workspaceRoot, sourceWorkspace);
  assert(await repositoryIdentity(source2, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il repository di origine \xE8 cambiato.");
  const root = await realpath9(target.workspaceRoot);
  const parent = path10.dirname(path10.join(root, info.workspace));
  await mkdir3(parent, { mode: 448, recursive: true });
  assert(await realpath9(parent) === parent, 409, "WORKTREE", "La directory dei worktree deve essere locale e senza collegamenti simbolici.");
  const checkout = path10.join(root, info.workspace);
  if (!await hasPath(checkout)) {
    assert(info.state === "preparing", 409, "WORKTREE_MISSING", "Il worktree \xE8 stato spostato o rimosso. Recuperalo prima di riprendere.");
    await gitOutput(source2, ["worktree", "add", "--detach", "--", checkout, info.baseCommit], signal);
  }
  assert(await realpath9(checkout) === checkout && await repositoryIdentity(checkout, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il percorso del worktree non corrisponde al repository di origine.");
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
  const source2 = await workspaceRoot(target.workspaceRoot, sourceWorkspace);
  assert(await repositoryIdentity(source2, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il repository di origine \xE8 cambiato.");
  const branch = candidateBranch(runId, info.candidateCommit);
  const ref = await git(source2, ["rev-parse", "--verify", "--quiet", branch], signal);
  signal.throwIfAborted();
  const absent = ref.exitCode === 1 && !ref.output.trim() && !ref.timedOut && !ref.cancelled;
  const matches = ref.ok && ref.output.trim() === info.candidateCommit;
  assert(matches || kind === "promotion" && absent, 409, "WORKTREE_CONFLICT", "Il riferimento di consegna non permette di confermare l\u2019esito.");
  if (kind === "promotion") return { applied: matches, branch, evidence: matches ? `${branch} = ${info.candidateCommit}` : `Riferimento assente: ${branch}` };
  const checkout = path10.join(await realpath9(target.workspaceRoot), info.workspace);
  const listing = await gitOutput(source2, ["worktree", "list", "--porcelain", "-z"], signal);
  const registered = listing.split("\0").includes("worktree " + checkout);
  const present = await hasPath(checkout);
  assert(registered === present, 409, "WORKTREE_CONFLICT", "Il registro Git e il filesystem riportano stati diversi per il worktree.");
  if (present) assert(await realpath9(checkout) === checkout && await repositoryIdentity(checkout, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il worktree di lavoro \xE8 cambiato.");
  return { applied: !present, branch, evidence: `Worktree ${info.workspace}: ${present ? "presente e registrato" : "assente dal filesystem e dal registro Git"}; ${branch} = ${info.candidateCommit}` };
}
async function promoteCandidate(target, sourceWorkspace, info, runId, signal) {
  assert(info.candidateCommit && GIT_ID.test(info.candidateCommit) && info.workspace === worktreePath(sourceWorkspace, runId), 409, "WORKTREE", "Nessun commit candidato per questa missione.");
  const source2 = await workspaceRoot(target.workspaceRoot, sourceWorkspace);
  assert(await repositoryIdentity(source2, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il repository di origine \xE8 cambiato.");
  const branch = candidateBranch(runId, info.candidateCommit);
  const prior = await git(source2, ["rev-parse", "--verify", "--quiet", branch], signal);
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
  const result2 = await git(source2, ["update-ref", "--stdin"], signal, command);
  signal.throwIfAborted();
  assert(result2.ok, 409, "WORKTREE_DRIFT", "La base Git \xE8 avanzata o il branch di consegna \xE8 gi\xE0 occupato. Il checkout di origine non \xE8 stato modificato.");
  return branch;
}
async function promotedSource(target, sourceWorkspace, info, signal) {
  assert(info.promotedRef && info.candidateCommit, 409, "WORKTREE_PROMOTION", "La consegna Git non \xE8 stata promossa.");
  const source2 = await workspaceRoot(target.workspaceRoot, sourceWorkspace);
  assert(await repositoryIdentity(source2, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il repository di origine \xE8 cambiato.");
  const promoted = await git(source2, ["rev-parse", "--verify", "--quiet", info.promotedRef], signal);
  assert(promoted.ok && promoted.output.trim() === info.candidateCommit, 409, "WORKTREE_PROMOTION", "Il riferimento promosso non identifica pi\xF9 la consegna.");
  return source2;
}
async function removeWorktree(target, sourceWorkspace, info, runId, signal) {
  assert(info.workspace === worktreePath(sourceWorkspace, runId) && info.promotedRef && info.candidateCommit, 409, "WORKTREE", "La pulizia richiede una consegna promossa.");
  const source2 = await promotedSource(target, sourceWorkspace, info, signal);
  const checkout = path10.join(await realpath9(target.workspaceRoot), info.workspace);
  if (!await hasPath(checkout)) return;
  assert(await realpath9(checkout) === checkout && await repositoryIdentity(checkout, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il worktree di lavoro \xE8 cambiato.");
  const status = await gitOutput(checkout, ["status", "--porcelain=v1", "--untracked-files=all", "--ignored=matching"], signal);
  assert(!status.trim(), 409, "WORKTREE_DIRTY", "Il worktree contiene modifiche o file aggiuntivi. Rivedili prima della pulizia.");
  await gitOutput(source2, ["worktree", "remove", "--", checkout], signal, "WORKTREE_DIRTY");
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
  const modules = profile.modules.map((module) => {
    const obj = objects.get(module.path);
    assert(obj, 409, "RC_MODULE", "Modulo assente dal commit candidato: " + module.path);
    return { ...module, ...obj };
  });
  const critical = /* @__PURE__ */ new Map(), workspace = new Workspace(directory, signal);
  for (const file of profile.reviewPaths) {
    const obj = objects.get(file);
    assert(obj?.objectType === "blob", 409, "RC_REVIEW_PATH", "File critico assente dal candidato: " + file);
    const bytes = await workspace.readOutput(file);
    assert(bytes.length <= 5e5 && !bytes.includes(0), 409, "RC_REVIEW_PATH", "La revisione del sorgente richiede un file di testo entro 500 KB.");
    const gitHash = createHash8(obj.objectId.length === 40 ? "sha1" : "sha256").update("blob " + bytes.length + "\0").update(bytes).digest("hex");
    assert(gitHash === obj.objectId, 409, "RC_REVIEW_CHANGED", "I byte del file critico differiscono dal commit candidato: " + file);
    critical.set(file, sha256(bytes));
  }
  return { modules, critical };
}

// src/resource-quarantine.ts
import path11 from "node:path";
import os3 from "node:os";
import { realpath as realpath10 } from "node:fs/promises";
async function canonicalLocal(candidate) {
  const missing = [];
  let current = candidate;
  for (; ; ) {
    try {
      return path11.join(await realpath10(current), ...missing.reverse());
    } catch (error2) {
      if (!["ENOENT", "ENOTDIR"].includes(String(error2.code))) throw error2;
      const parent = path11.dirname(current);
      if (parent === current) throw error2;
      missing.push(path11.basename(current));
      current = parent;
    }
  }
}
async function canonicalWorkspaceResource(target, workspace = ".") {
  if (!path11.isAbsolute(target.workspaceRoot) || path11.isAbsolute(workspace) || workspace.includes("\\") || workspace.includes("\0") || workspace.split("/").includes("..")) {
    throw new Error("Invalid configured workspace resource.");
  }
  const root = path11.resolve(target.workspaceRoot), destination = path11.resolve(root, workspace);
  if (destination !== root && !destination.startsWith(root.endsWith(path11.sep) ? root : root + path11.sep)) throw new Error("Workspace is outside the configured execution root.");
  const machineId = target.resourceMachineId ?? (target.kind === "local" ? `local:${os3.hostname()}` : `node:${target.nodeId}`);
  if (!machineId || machineId.length > 300 || /[\r\n\0]/u.test(machineId)) throw new Error("Invalid execution resource machine identity.");
  return { machineId, path: target.kind === "local" ? await canonicalLocal(destination) : path11.posix.normalize(destination) };
}
function workspaceResourcesOverlap(a, b) {
  if (a.machineId !== b.machineId) return false;
  const left = path11.posix.normalize(a.path), right = path11.posix.normalize(b.path);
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
  const receipt2 = {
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
    receipt2.detail = merge.output.slice(0, 12e3);
    return receipt2;
  }
  assert(merge.ok && !merge.truncated, 409, "TASK_INTEGRATION_UNSUPPORTED", "Il target non supporta l\u2019integrazione Git controllata. Mantieni i writer seriali.");
  const tree = merge.output.split("\n")[0].trim();
  assert(objectId.test(tree), 409, "TASK_CANDIDATE", "Git non ha restituito un albero di integrazione valido.");
  const commit = await output(checkout, ["commit-tree", tree, "-p", head, "-p", task.candidateCommit, "-m", `yed1z integrate ${taskId}`], signal);
  assert(objectId.test(commit), 409, "TASK_CANDIDATE", "Identit\xE0 del candidato integrato non valida.");
  assert(await output(checkout, ["rev-parse", "--verify", "HEAD"], signal) === head, 409, "TASK_BASE_CHANGED", "La base \xE8 avanzata durante la preparazione dell\u2019integrazione.");
  let changed2 = false;
  try {
    changed2 = true;
    await output(checkout, ["read-tree", "-u", "-m", head, commit], signal);
    await output(checkout, ["update-ref", "--no-deref", "HEAD", commit, head], signal);
  } catch (error2) {
    if (changed2) throw new AppError(409, "EXECUTION_UNCERTAIN", "Integrazione interrotta: riconcilia il candidato comune prima di continuare. " + String(error2));
    throw error2;
  }
  return { ...receipt2, state: "integrated", integratedCommit: commit, detail: `Integrato ${task.candidateCommit} in ${commit}; revisione e test comuni ancora necessari.` };
}

// src/execution/worktree-operation.ts
var isWorktreeOperation = (operation) => operation.kind.startsWith("worktree-");
async function executeWorktreeOperation(request2, operation) {
  const { target, signal } = request2;
  const workspace = request2.workspace ?? ".";
  const idPattern = /^run_[a-f0-9]{32}$/u;
  const commit = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u;
  const validate = (info, runId, source2) => {
    assert(info && typeof info.workspace === "string" && commit.test(info.baseCommit) && (!info.candidateCommit || commit.test(info.candidateCommit)) && /^[a-f0-9]{64}$/u.test(info.sourceRepository) && idPattern.test(runId), 400, "WORKTREE", "Identit\xE0 del worktree non valida.");
    if (source2 !== void 0) assert(worktreePath(source2, runId) === info.workspace, 409, "WORKTREE", "Worktree esterno al repository della missione.");
    else assert(info.workspace === workspace && (workspace === worktreePath(".", runId) || workspace.endsWith("/" + worktreePath(".", runId))), 409, "WORKTREE", "Worktree esterno al perimetro del runner.");
  };
  const dispatch = async () => {
    switch (operation.kind) {
      case "worktree-identify":
        return identifyWorktree(target, workspace, operation.runId, signal);
      case "worktree-prepare":
      case "worktree-promote":
      case "worktree-remove":
      case "worktree-promoted-source":
      case "worktree-inspect-effect": {
        const { info, runId } = operation;
        validate(info, runId, workspace);
        if (operation.kind === "worktree-prepare") return ensureWorktree(target, workspace, info, runId, signal);
        if (operation.kind === "worktree-promote") return promoteCandidate(target, workspace, info, runId, signal);
        if (operation.kind === "worktree-remove") return removeWorktree(target, workspace, info, runId, signal);
        if (operation.kind === "worktree-promoted-source") return promotedSource(target, workspace, info, signal);
        assert(operation.kind === "worktree-inspect-effect" && ["promotion", "cleanup"].includes(operation.effect), 400, "WORKTREE", "Tipo di verifica del worktree non valido.");
        return inspectWorktreeEffect(target, workspace, info, runId, operation.effect, signal);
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
        validate(operation.common, operation.runId, workspace);
        return prepareTaskWorktree(target, workspace, operation.common, operation.taskId, signal);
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
  if (isWorkspaceMutation(operation.kind)) await request2.assertWritable?.();
  const data = await gitProcessRecorder.run(request2.recordProcess, dispatch);
  return { ok: true, output: "Operazione Git del workspace completata.", data, evidence: [] };
}

// src/execution/remote-git.ts
import { mkdtemp as mkdtemp3, rm as rm3 } from "node:fs/promises";
import { tmpdir as tmpdir2 } from "node:os";
import path13 from "node:path";

// src/execution/git-workspace.ts
import { spawn as spawn2 } from "node:child_process";
import { lstat as lstat10, readdir as readdir3 } from "node:fs/promises";
import path12 from "node:path";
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
    const child = spawn2(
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
      } catch (error2) {
        reject(error2);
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
  const opts = { signal }, dot = await lstat10(path12.join(root, ".git")).catch(() => void 0);
  if (!dot) return (await readdir3(root)).length ? { state: "unavailable", reason: "not-repository" } : { state: "empty" };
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
async function executeRemoteGit(request2) {
  const op = request2.operation, startedAt = now();
  assert(Array.isArray(op.origins) && op.origins.length <= 128 && op.origins.every((origin) => {
    try {
      const u = new URL(origin);
      return ["http:", "https:"].includes(u.protocol) && u.origin === origin;
    } catch {
      return false;
    }
  }), 400, "GIT_ORIGINS", "Host Git non validi.");
  const root = await workspaceRoot(request2.target.workspaceRoot, request2.workspace);
  const resource = await canonicalWorkspaceResource(request2.target, request2.workspace);
  const result2 = (data) => ({
    ok: true,
    output: "Git operation observed on execution target.",
    data,
    evidence: [{ kind: op.kind, targetId: request2.target.id, workspace: request2.workspace ?? ".", startedAt, finishedAt: now() }]
  });
  await request2.assertReadable?.();
  if (op.kind === "git-inspect") return result2({ checkout: await inspect(root, op.origins, request2.signal), resource });
  const repository = endpoint(op.repository, op.origins), branch = validBranch(op.branch);
  assert(op.auth === void 0 || typeof op.auth === "string" && op.auth.length <= 6e3 && /^Authorization: Basic [A-Za-z0-9+/]+={0,2}$/u.test(op.auth), 400, "GIT_AUTH", "Credenziale Git non valida.");
  const temp = await mkdtemp3(path13.join(tmpdir2(), "yed1z-git-account-"));
  const local = { signal: request2.signal };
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
    const clone = op.action === "clone", checkout = await inspect(root, op.origins, request2.signal);
    const consistent = async () => {
      const current = await inspect(root, op.origins, request2.signal);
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
    const allowed = await request2.approve({
      kind: "write",
      title: "Git " + op.action,
      detail: JSON.stringify(gitIntent(op)),
      targetId: request2.target.id,
      workspace: request2.workspace ?? ".",
      digest: hash(JSON.stringify(gitIntent(op)))
    });
    if (!allowed) return { ok: false, denied: true, output: "Git operation not approved.", evidence: [] };
    await request2.assertWritable?.();
    request2.signal.throwIfAborted();
    await consistent();
    const processes = { onStart: (pid) => request2.recordProcess?.({ pid, state: "started" }), onClose: (pid) => request2.recordProcess?.({ pid, state: "closed" }) };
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
      const last = await inspect(root, op.origins, request2.signal);
      assert(last.head === (op.action === "fetch" ? op.expectedHead : op.expected) && (op.action !== "fetch" || last.trackingHead === op.expected) && last.branch === branch && last.repository === repository && (op.action === "fetch" || !last.dirty), 409, "GIT_OBSERVATION", "Checkout da riconciliare.");
    }
    return result2({ head: op.expected, resource });
  } finally {
    await rm3(temp, { recursive: true, force: true });
  }
}

// src/execution/workspace-scope.ts
import path14 from "node:path";
import { realpath as realpath11 } from "node:fs/promises";
function boundedWritePath(operation) {
  if (operation?.kind !== "write" && operation?.kind !== "create-directory" && operation?.kind !== "receive-upload" && operation?.kind !== "trash-workbench-entry" || operation.boundedPath !== true) return;
  const value2 = relativePath(operation.path);
  if (operation.kind === "trash-workbench-entry") {
    assert(
      !value2.includes("/") && !!operation.directoryIdentity && !!operation.machineIdentity,
      403,
      "WORKSPACE_PATH",
      "Seleziona un singolo file nella cartella verificata."
    );
  }
  assert(
    path14.posix.normalize(value2) === value2 && value2 !== "." && !workbenchProtectedPath(value2),
    403,
    "WORKSPACE_PATH",
    "Scegli un file o una sottocartella nel workspace autorizzato."
  );
  return value2;
}
async function assertNarrowWorkspace(target, workspace, operation) {
  if (target.workspaceSubdirectoriesOnly !== true) return;
  const leaf = boundedWritePath(operation);
  const resource = await canonicalWorkspaceResource(target, leaf ? path14.posix.join(workspace ?? ".", leaf) : workspace);
  const root = target.kind === "local" ? await realpath11(target.workspaceRoot) : path14.posix.normalize(target.workspaceRoot);
  if (operation?.kind === "process" && operation.serverExecution?.mode === "native-v1" && operation.serverExecution.path === root && resource.path === root && (workspace ?? ".") === "." && target.kind === "local" && root !== "/") return;
  assert(resource.path !== root && resource.path.startsWith(root === "/" ? "/" : root + "/"), 409, "WORKSPACE_SCOPE", "Seleziona una sottocartella del server: la root di navigazione non \xE8 un workspace modificabile.");
  if (target.runnerStateDirectory) {
    const protectedPath2 = target.kind === "local" ? await realpath11(target.runnerStateDirectory).catch(() => path14.resolve(target.runnerStateDirectory)) : path14.posix.normalize(target.runnerStateDirectory);
    assert(!workspaceResourcesOverlap(resource, { machineId: resource.machineId, path: protectedPath2 }), 409, "RUNNER_STATE_PROTECTED", "La cartella si sovrappone al journal del nodo. Seleziona un progetto disgiunto.");
  }
}

// src/execution/local.ts
import { lstat as lstat12, mkdir as mkdir5, realpath as realpath12, statfs as statfs3 } from "node:fs/promises";
import path16 from "node:path";

// src/execution/artifacts.ts
import { createHash as createHash9 } from "node:crypto";
import { constants as constants8 } from "node:fs";
import { chmod, lstat as lstat11, mkdir as mkdir4, mkdtemp as mkdtemp4, open as open7, readdir as readdir4, rm as rm4, writeFile as writeFile3 } from "node:fs/promises";
import path15 from "node:path";
import os4 from "node:os";
var SKIP = /* @__PURE__ */ new Set([".git", "node_modules", ".venv", "venv", ".ssh", ".aws", ".azure", ".gnupg", ".cloudflared", ".codex", WORKTREE_DIRECTORY]);
function excluded(relative) {
  const parts = relative.split("/");
  return parts.some((part) => SKIP.has(part)) || protectedPath(parts.map((part) => ["dist", "build", ".next"].includes(part) ? "__build_output__" : part).join("/"));
}
async function collect(root, signal, destination) {
  const entries2 = [];
  let bytes = 0;
  async function visit(directory, depth) {
    signal.throwIfAborted();
    if (depth > 64) throw new Error("Artifact exceeds the maximum directory depth.");
    for (const name of (await readdir4(directory)).sort()) {
      signal.throwIfAborted();
      const absolute = path15.join(directory, name), relative = path15.relative(root, absolute).split(path15.sep).join("/");
      if (excluded(relative)) continue;
      if (entries2.length >= 3e4) throw new Error("Artifact exceeds the 30,000 entry limit.");
      const before = await lstat11(absolute), copied = destination ? path15.join(destination, relative) : void 0;
      if (before.isSymbolicLink()) throw new Error(`Artifact contains a symbolic link (${relative}); materialize its intended content before verification.`);
      if (before.isDirectory()) {
        entries2.push({ path: relative, kind: "directory" });
        if (copied) await mkdir4(copied, { mode: 448 });
        await visit(absolute, depth + 1);
        continue;
      }
      if (!before.isFile()) throw new Error(`Artifact contains an unsupported entry (${relative}).`);
      bytes += before.size;
      if (bytes > 512 * 1024 * 1024) throw new Error("Artifact exceeds the 512 MiB snapshot limit.");
      const source2 = await open7(absolute, constants8.O_RDONLY | (constants8.O_NOFOLLOW ?? 0));
      const output2 = copied ? await open7(copied, constants8.O_CREAT | constants8.O_EXCL | constants8.O_WRONLY, 384) : void 0;
      try {
        const opened = await source2.stat();
        if (!opened.isFile() || opened.ino !== before.ino || opened.dev !== before.dev) throw new Error("Artifact changed while opening a file.");
        const digest4 = createHash9("sha256");
        let readBytes = 0;
        if (before.size) {
          signal.throwIfAborted();
          for await (const raw of source2.createReadStream({ autoClose: false, signal, end: before.size - 1 })) {
            const chunk = raw;
            digest4.update(chunk);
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
        const after = await lstat11(absolute), descriptor = await source2.stat();
        if (readBytes !== before.size || after.ino !== before.ino || after.dev !== before.dev || after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs || descriptor.ctimeMs !== before.ctimeMs || after.mode !== before.mode) {
          throw new Error("Artifact changed while its immutable snapshot was being prepared. Reverify.");
        }
        entries2.push({ path: relative, kind: "file", sha256: digest4.digest("hex"), bytes: readBytes, executable: before.mode & 73 });
        if (output2) {
          await output2.sync();
          await output2.chmod(292 | before.mode & 73);
        }
      } finally {
        await source2.close();
        await output2?.close();
      }
    }
  }
  await visit(root, 0);
  const digest3 = createHash9("sha256").update(JSON.stringify({ schema: 1, entries: entries2 })).digest("hex");
  return { schema: 1, digest: digest3, entries: entries2, bytes };
}
async function artifactManifest(root, signal) {
  return collect(root, signal);
}
async function stageArtifact(root, signal) {
  const parent = await mkdtemp4(path15.join(os4.tmpdir(), "yed1z-artifact-"));
  await chmod(parent, 448);
  const stagedRoot = path15.join(parent, "content"), manifestPath = path15.join(parent, "manifest.json");
  await mkdir4(stagedRoot, { mode: 448 });
  const dispose = async () => {
    async function thaw(directory) {
      await chmod(directory, 448);
      for (const entry of await readdir4(directory, { withFileTypes: true })) if (entry.isDirectory()) await thaw(path15.join(directory, entry.name));
    }
    await thaw(parent).catch(() => {
    });
    await rm4(parent, { recursive: true, force: true });
  };
  try {
    const manifest = await collect(root, signal, stagedRoot);
    await writeFile3(manifestPath, JSON.stringify(manifest, null, 2) + "\n", { flag: "wx", mode: 256 });
    for (const entry of manifest.entries.filter((entry2) => entry2.kind === "directory").reverse()) await chmod(path15.join(stagedRoot, entry.path), 365);
    await chmod(stagedRoot, 365);
    return { root: stagedRoot, manifestPath, manifest, dispose };
  } catch (error2) {
    await dispose();
    throw error2;
  }
}

// src/execution/local.ts
function recipe(request2, id) {
  const value2 = request2.target.commands.find((item) => item.id === id);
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
async function runRecipe(request2, workspace, command, artifactEnvironment) {
  await request2.assertWritable?.();
  let cwd;
  if (artifactEnvironment) {
    const relative = command.cwd ?? ".";
    if (path16.isAbsolute(relative) || relative.includes("\\") || relative.includes("\0") || relative.split("/").includes("..")) throw new Error("Deployment cwd must stay inside the artifact snapshot.");
    cwd = await realpath12(path16.resolve(workspace.root, relative));
    if (cwd !== workspace.root && !cwd.startsWith(workspace.root + path16.sep) || !(await lstat12(cwd)).isDirectory()) throw new Error("Deployment cwd is outside the artifact snapshot.");
  } else cwd = await workspace.resolve(command.cwd ?? ".");
  request2.onEvent?.({ type: "execution", targetId: request2.target.id, kind: command.verification ? "verify" : "command", message: command.label });
  const result2 = await runProcess(command.argv, { cwd, signal: request2.signal, timeoutMs: command.timeoutMs, artifactEnvironment, onProcess: request2.recordProcess });
  return { ok: result2.ok, output: result2.output, exitCode: result2.exitCode, evidence: [{ ...result2, output: void 0, terminal: terminalReceipt(command.argv, cwd, result2.output, result2.truncated, result2.exitCode), kind: command.verification ? "verification" : "command", targetId: request2.target.id, workspace: request2.workspace ?? ".", recipeId: command.id }] };
}
async function approval(request2, kind, title, detail) {
  request2.signal.throwIfAborted();
  const allowed = await request2.approve({ kind, title, detail, targetId: request2.target.id, workspace: request2.workspace ?? ".", digest: sha256(detail) });
  request2.signal.throwIfAborted();
  if (allowed) await request2.assertWritable?.();
  return allowed === true;
}
function result(request2, startedAt, output2, data) {
  return { ok: true, output: output2, data, evidence: [{ kind: request2.operation.kind, targetId: request2.target.id, workspace: request2.workspace ?? ".", startedAt, finishedAt: (/* @__PURE__ */ new Date()).toISOString(), outputSha256: sha256(output2) }] };
}
async function searchText(request2, startedAt, query, scope, read) {
  const matches = [];
  let omitted = 0;
  for (const file of typeof scope === "string" ? [scope] : scope.files) {
    request2.signal.throwIfAborted();
    const scan2 = lineMatches(query, 101 - matches.length);
    try {
      await read(file, scan2.consume);
    } catch (error2) {
      request2.signal.throwIfAborted();
      if (typeof scope === "string") throw error2;
      omitted++;
      continue;
    }
    for (const hit of scan2.finish()) matches.push(file + ":" + hit.line + ": " + hit.text);
    if (matches.length > 100) break;
  }
  request2.signal.throwIfAborted();
  await request2.assertReadable?.();
  const truncated = typeof scope !== "string" && scope.truncated || omitted > 0 || matches.length > 100;
  const rows = matches.slice(0, 100);
  const output2 = rows.join("\n") || "No matches in the bounded scan.";
  const skipped = omitted ? "\n[" + omitted + " file(s) omitted. Search a specific readable text file directly for larger logs.]" : "";
  return result(request2, startedAt, output2 + skipped + (truncated ? "\n[Search truncated]" : ""), {
    matches: rows.length,
    bounded: true,
    truncated,
    ...omitted && { omitted },
    ...typeof scope === "string" && { searchedFile: scope }
  });
}
function denied() {
  return { ok: false, denied: true, output: "Action denied. Do not retry it through another tool or target.", evidence: [] };
}
async function revision(workspace) {
  const git4 = await runProcess(["git", "rev-parse", "--verify", "HEAD"], { cwd: workspace.root, signal: workspace.signal, timeoutMs: 3e3 }).catch(() => void 0);
  const gitCommit = git4?.ok && /^[0-9a-f]{40,64}$/u.test(git4.output.trim()) ? git4.output.trim() : void 0;
  const digest3 = sha256(JSON.stringify([gitCommit, await workspaceDigest(workspace)]));
  return { digest: digest3, gitCommit, artifactDigest: (await artifactManifest(workspace.root, workspace.signal)).digest };
}
async function executeLocal(request2) {
  if (isInfrastructureOperation(request2.operation)) return executeInfrastructure(request2, request2.operation);
  if (request2.target.workspaceSubdirectoriesOnly === true) {
    const previous = request2.assertWritable;
    request2 = { ...request2, assertWritable: async () => {
      await previous?.();
      await assertNarrowWorkspace(request2.target, request2.workspace, request2.operation);
    } };
  }
  request2.signal.throwIfAborted();
  const startedAt = (/* @__PURE__ */ new Date()).toISOString(), op = request2.operation;
  if (op.kind === "command-capability") {
    await request2.assertReadable?.();
    if (op.direct) {
      const supported = request2.target.kind === "local" && supportsServerCommand();
      return result(
        request2,
        startedAt,
        supported ? "Server user session available." : "Native server execution unavailable.",
        { nativeServer: supported }
      );
    }
    const available2 = await commandSandboxAvailable(request2.signal);
    const data = available2 ? { commandSandbox: COMMAND_SANDBOX } : { reason: "Il runner richiede bwrap senza setuid e uno scope systemd utente con limiti memoria/processi/CPU verificabili." };
    return result(request2, startedAt, available2 ? "Terminal sandbox verified." : data.reason, data);
  }
  if (isWorkspaceMutation(op.kind)) await request2.assertWritable?.();
  if (isWorktreeOperation(op)) return executeWorktreeOperation(request2, op);
  if (isRemoteGit(op.kind)) return executeRemoteGit(request2);
  if (op.kind === "trash-workbench-entry") return executeWorkbenchTrash(request2);
  if (isWorkbenchRead(op.kind)) return executeWorkbenchRead(request2);
  if (op.kind === "telemetry") {
    const { collectLocalTelemetry: collectLocalTelemetry2 } = await Promise.resolve().then(() => (init_local_telemetry(), local_telemetry_exports));
    const data = await collectLocalTelemetry2(request2.signal);
    return result(request2, startedAt, JSON.stringify(data), data);
  }
  if (op.kind === "prepare") {
    if (!path16.isAbsolute(request2.target.workspaceRoot)) throw new Error("Configured workspace root must be absolute.");
    const base = await realpath12(request2.target.workspaceRoot);
    if (!(await lstat12(base)).isDirectory()) throw new Error("Configured workspace root must already be a directory.");
    const relative = request2.workspace ?? ".", guard2 = new Workspace(base, request2.signal), destination = await guard2.resolve(relative, true);
    const sameParent = async () => {
      if (op.parentIdentity === void 0) return true;
      if (relative === "." || !/^[a-f0-9]{64}$/u.test(op.parentIdentity)) return false;
      const parent = await guard2.resolve(path16.dirname(relative)).then((folder) => lstat12(folder)).catch(() => void 0);
      return !!parent?.isDirectory() && directoryIdentity(parent) === op.parentIdentity;
    };
    const changed2 = () => ({ ok: false, output: "The parent folder changed. Reload the folder picker.", evidence: [] });
    if (!await sameParent()) return changed2();
    let exists = false;
    try {
      const entry = await lstat12(destination);
      if (!entry.isDirectory()) throw new Error("Project workspace is not a directory.");
      exists = true;
    } catch (error2) {
      if (error2.code !== "ENOENT") throw error2;
    }
    if (exists) return result(request2, startedAt, "Workspace already available.", { targetId: request2.target.id, workspace: relative, created: false });
    const detail = `Target: ${request2.target.id}
Create project workspace: ${relative}
The operator-configured parent must already exist.`;
    if (!await approval(request2, "write", `Prepare workspace ${relative}`, detail)) return denied();
    if (!await sameParent()) return changed2();
    await guard2.resolve(relative, true);
    await mkdir5(destination, { recursive: op.parentIdentity === void 0, mode: 448 });
    await guard2.resolve(relative);
    return result(request2, startedAt, "Project workspace prepared.", { targetId: request2.target.id, workspace: relative, created: true });
  }
  const root = await workspaceRoot(request2.target.workspaceRoot, request2.workspace), workspace = new Workspace(root, request2.signal);
  if (op.kind === "hash-file") {
    const data = await inspectFile(request2, workspace, op);
    return { ...result(request2, startedAt, JSON.stringify(data), data), ok: data.matches !== false };
  }
  if (op.kind === "download") return executeDownload(request2, workspace, op);
  if (op.kind === "process") return op.serverExecution ? executeServerCommand(request2, workspace, op) : executeControlledCommand(request2, workspace, op);
  if (op.kind === "inspect-terminal") {
    await request2.assertReadable?.();
    request2.signal.throwIfAborted();
    if (workbenchProtectedPath(root)) throw new Error("The workspace contains protected data.");
    if (op.inspection !== "directory" && op.inspection !== "disk-space") throw new Error("Workspace inspection is not supported.");
    const disk = op.inspection === "disk-space";
    if (process.platform !== "win32") {
      for (const bin of ["/usr/bin", "/bin"]) {
        const argv = disk ? [`${bin}/df`, "-h", "."] : [`${bin}/pwd`];
        const observed2 = await runProcess(argv, { cwd: root, signal: request2.signal, timeoutMs: 5e3 }).catch((error2) => {
          if (error2.code !== "ENOENT") throw error2;
        });
        if (observed2) {
          return { ok: observed2.ok, output: observed2.output, exitCode: observed2.exitCode, evidence: [{
            ...observed2,
            output: void 0,
            kind: op.kind,
            targetId: request2.target.id,
            workspace: request2.workspace ?? ".",
            terminal: terminalReceipt(argv, root, observed2.output, observed2.truncated, observed2.exitCode)
          }] };
        }
      }
    }
    const filesystem = disk ? await statfs3(root, { bigint: true }) : void 0;
    request2.signal.throwIfAborted();
    const availableBytes = filesystem && filesystem.bavail * filesystem.bsize;
    const totalBytes = filesystem && filesystem.blocks * filesystem.bsize;
    const format = (bytes) => (Number(bytes) / 1024 ** 3).toFixed(2);
    const output2 = availableBytes === void 0 || totalBytes === void 0 ? root : `${root}
${format(availableBytes)} GiB available of ${format(totalBytes)} GiB (${availableBytes} bytes available).`;
    const observed = result(request2, startedAt, output2);
    const label = op.inspection === "directory" ? "Cartella di lavoro (sonda sistema)" : "Spazio disponibile (sonda sistema)";
    observed.evidence[0].terminal = terminalReceipt(label, root, output2, false);
    return observed;
  }
  if ((op.kind === "verify" || op.kind === "deploy") && op.expectedRecipeDigest && recipeDigest(request2.target, op.kind, op.recipeId) !== op.expectedRecipeDigest) {
    return { ok: false, output: "The recipe installed on the runner differs from the verified definition.", evidence: [] };
  }
  if (op.kind === "snapshot") {
    const data = await revision(workspace);
    return result(request2, startedAt, `Workspace SHA256 ${data.digest}`, data);
  }
  if (op.kind === "list") {
    const data = await workspace.list(op.directory);
    return result(request2, startedAt, data.files.join("\n") + (data.truncated ? "\n[bounded listing truncated]" : ""), data);
  }
  if (op.kind === "read-output") {
    try {
      const bytes = await workspace.readOutput(op.path);
      const sha2 = sha256(bytes);
      if (op.raw) return result(request2, startedAt, "Delivery file read.", { encoding: "base64", content: bytes.toString("base64"), sha256: sha2 });
      const content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
      if (content.includes("\0") || bytes.length > MAX_FILE_BYTES) throw new Error("This coordinator supports text delivery only.");
      return result(request2, startedAt, "Delivery file read.", { content, sha256: sha2 });
    } catch (error2) {
      if (error2.code === "ENOENT") return result(request2, startedAt, "Delivery file absent.", { missing: true });
      throw error2;
    }
  }
  if (op.kind === "read") {
    const start = op.startLine ?? 1, end = op.endLine ?? start + 299;
    const { data, text } = await workspace.readLines(op.path, start, end, op.startLine !== void 0 || op.endLine !== void 0);
    const description = start > data.totalLines ? "Requested line " + start + " is past the end of the file (" + data.totalLines + " lines)." : "lines " + start + "-" + data.lastLine + " / " + data.totalLines + (data.completeLines ? "" : " [Text truncated. Request fewer lines or use search_files for a long line.]");
    const output2 = "SHA256 " + data.sha256 + " \xB7 " + description + "\n" + text;
    return result(request2, startedAt, output2, data);
  }
  if (op.kind === "search" || op.kind === "search-workbench-text") {
    if (typeof op.query !== "string" || !op.query || op.query.length > 2e3) throw new Error("Search requires 1\u20132000 literal characters.");
    await request2.assertReadable?.();
    const directory = op.kind === "search" ? op.directory : op.path;
    const journal = request2.target.runnerStateDirectory && path16.resolve(request2.target.runnerStateDirectory);
    const excluded2 = op.kind === "search" ? void 0 : (relative) => {
      const location = path16.resolve(root, relative);
      return workbenchProtectedPath(relative) || !!journal && (location === journal || location.startsWith(journal + path16.sep));
    };
    if (excluded2 && (workbenchProtectedPath(root) || excluded2(directory ?? "."))) throw new Error("Protected workspace path.");
    const scope = directory && directory !== "." ? await lstat12(await workspace.resolve(directory)) : void 0;
    if (scope && !scope.isDirectory() && !scope.isFile()) throw new Error("Search requires a directory or a regular text file.");
    const singleFile = scope?.isFile() && directory ? path16.posix.normalize(directory) : void 0;
    return searchText(request2, startedAt, op.query, singleFile ?? await workspace.list(directory, excluded2), (file, consume) => workspace.scanText(file, !!singleFile, consume));
  }
  if (op.kind === "create-directory") {
    let destination;
    let parent;
    try {
      destination = await workspace.resolve(op.path, true);
      if (destination === root) throw new Error("Choose a directory below the workspace root.");
      parent = await lstat12(await workspace.resolve(path16.dirname(op.path)));
      if (!parent.isDirectory()) throw new Error("The parent directory must already exist.");
      const current = await lstat12(destination).catch((error2) => {
        if (error2.code !== "ENOENT") throw error2;
      });
      if (current) {
        if (!current.isDirectory()) throw new Error("That path is already occupied by another filesystem entry.");
        return result(request2, startedAt, `Directory already exists: ${destination}`, { path: op.path, directory: destination, created: false });
      }
    } catch (error2) {
      return { ok: false, output: error2 instanceof Error ? error2.message : "Invalid directory path.", evidence: [] };
    }
    const detail = `Target: ${request2.target.id}
Workspace: ${request2.workspace ?? "."}
Create directory: ${destination}`;
    if (!await approval(request2, "write", `Crea cartella ${op.path}`, detail)) return denied();
    const approvedDestination = await workspace.resolve(op.path, true);
    const currentParent = await lstat12(path16.dirname(approvedDestination));
    if (approvedDestination !== destination || parent.dev !== currentParent.dev || parent.ino !== currentParent.ino) throw new Error("Directory path changed during approval.");
    await mkdir5(destination, { mode: 448 });
    if (!(await lstat12(await workspace.resolve(op.path))).isDirectory()) throw new Error("Cannot confirm the created directory.");
    return result(request2, startedAt, `Directory created: ${destination}`, { path: op.path, directory: destination, created: true });
  }
  if (op.kind === "write") {
    if (typeof op.content !== "string" || Buffer.byteLength(op.content) > MAX_FILE_BYTES || op.content.includes("\0")) throw new Error("Text file exceeds 500 KB or is invalid.");
    await workspace.resolve(op.path, true);
    let before;
    try {
      before = await workspace.read(op.path);
    } catch (error2) {
      if (error2.code !== "ENOENT") throw error2;
    }
    if (before !== void 0 && op.expectedSha256 === void 0) throw new Error("Modifying an existing file requires expectedSha256 from read_file.");
    if (op.expectedSha256 !== void 0 && op.expectedSha256 !== sha256(before ?? "")) throw new Error("File hash changed. Read the current file before editing.");
    if (before === op.content) return result(request2, startedAt, "No change needed.");
    const detail = `Target: ${request2.target.id}
Workspace: ${request2.workspace ?? "."}
File: ${op.path}

--- Before
${before ?? "(new file)"}

+++ After
${op.content}`;
    if (!await approval(request2, "write", `Write ${op.path}`, detail)) return denied();
    await workspace.write(op.path, op.content, before);
    const saved = result(request2, startedAt, `Saved ${op.path}; SHA256 ${sha256(op.content)}`, { beforeSha256: before === void 0 ? null : sha256(before), sha256: sha256(op.content) });
    const savedPath = path16.posix.normalize(op.path);
    saved.evidence[0].patch = writePatch(savedPath, before, op.content);
    return { ...saved, changedFiles: [savedPath] };
  }
  if (op.kind === "command" || op.kind === "verify") {
    const command = recipe(request2, op.recipeId);
    if (op.kind === "verify" && command.verification !== true) throw new Error("This recipe is not an operator-defined verification.");
    if (op.kind === "command" && !await approval(request2, "command", command.label, `Target: ${request2.target.id}
Workspace: ${request2.workspace ?? "."}
Recipe: ${command.id}
Argv: ${JSON.stringify(command.argv)}
Directory: ${command.cwd ?? "."}`)) return denied();
    if (op.kind === "command" && (op.captureOutputs || op.observeChanges)) {
      const previous = previousTextSnapshot();
      const snapshot2 = async (before2 = false) => {
        const preview = before2 ? previous : void 0;
        const files = /* @__PURE__ */ new Map();
        if (op.captureOutputs) {
          await workspaceDigest(workspace, files, preview);
        } else {
          const bounded = new Workspace(root, AbortSignal.any([request2.signal, AbortSignal.timeout(1e3)]));
          try {
            await workspaceDigest(bounded, files, { ...preview, exclude: workbenchProtectedPath });
          } catch {
            request2.signal.throwIfAborted();
            return;
          }
        }
        return files;
      };
      const before = await snapshot2(true);
      const outcome = await runRecipe(request2, workspace, command);
      if (!before || request2.signal.aborted || outcome.evidence.some((entry) => entry.timedOut || entry.cancelled)) return outcome;
      const after = await snapshot2().catch((error2) => {
        if (outcome.ok) throw error2;
        request2.signal.throwIfAborted();
        return void 0;
      });
      if (!after) return outcome;
      const observed = compareFileSnapshots(before, after);
      if (op.captureOutputs && observed.length > 256 && outcome.ok)
        throw new Error("La ricetta ha modificato pi\xF9 di 256 file. Ispeziona il workspace prima di proseguire.");
      const fileChanges = observed.slice(0, 256);
      const commandReceipt = outcome.evidence[0];
      const patches = await observedPatches(workspace, previous.texts, fileChanges, {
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
    return await runRecipe(request2, workspace, command);
  }
  if (op.kind === "deploy") {
    const deployment = request2.target.deployments?.find((item) => item.id === op.recipeId);
    if (!deployment) throw new Error("Deployment recipe is not configured.");
    return await deploy(request2, workspace, deployment, startedAt);
  }
  throw new Error("Unsupported operation.");
}
function validateHealthVersion(deployment) {
  const version = deployment.health.version;
  if (!version || Boolean(version.header) === Boolean(version.jsonField)) throw new Error("Deployment health requires exactly one artifact version header or JSON field. Upgrade the recipe before deploying.");
  if (version.header && !/^[a-zA-Z0-9-]{1,100}$/u.test(version.header)) throw new Error("Invalid deployment version header.");
  if (version.jsonField && (!/^[a-zA-Z0-9_.-]{1,200}$/u.test(version.jsonField) || version.jsonField.split(".").some((part) => ["__proto__", "prototype", "constructor"].includes(part)))) throw new Error("Invalid deployment version JSON field.");
}
async function checkHealth(request2, deployment, expectedArtifactDigest, once = false) {
  const health = deployment.health, url = new URL(health.url);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.hash) throw new Error("Invalid operator-configured health URL.");
  const attempts = once ? 1 : Math.max(1, Math.min(10, health.attempts ?? 3));
  let status, detail = "", artifactDigest;
  for (let i = 0; i < attempts; i++) {
    request2.signal.throwIfAborted();
    artifactDigest = void 0;
    try {
      const response = await fetch(url, { redirect: "error", signal: AbortSignal.any([request2.signal, AbortSignal.timeout(Math.max(100, Math.min(3e4, health.timeoutMs ?? 5e3)))]) });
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
    } catch (error2) {
      request2.signal.throwIfAborted();
      detail = `Health check failed: ${error2 instanceof Error ? error2.message : "request error"}`;
    }
    if (i + 1 < attempts) await new Promise((resolve, reject) => {
      const timer = setTimeout(done, 300);
      function done() {
        request2.signal.removeEventListener("abort", abort);
        resolve();
      }
      function abort() {
        clearTimeout(timer);
        request2.signal.removeEventListener("abort", abort);
        reject(request2.signal.reason);
      }
      request2.signal.addEventListener("abort", abort, { once: true });
      if (request2.signal.aborted) abort();
    });
  }
  return { ok: false, status, output: detail, artifactDigest };
}
async function releaseStep(request2, workspace, _deployment, phase, recipeId, index, environment) {
  const step = { id: `${phase}:${index}:${recipeId}`, phase, recipeId, state: "running", startedAt: (/* @__PURE__ */ new Date()).toISOString() };
  await request2.assertWritable?.();
  await request2.recordStep?.(step);
  try {
    const result2 = await runRecipe(request2, workspace, recipe(request2, recipeId), environment);
    for (const evidence of result2.evidence) {
      evidence.stepId = step.id;
      evidence.operationId = request2.operationId;
      evidence.artifactDigest = environment.YED1Z_ARTIFACT_DIGEST;
    }
    step.state = result2.evidence.some((item) => item.cancelled || item.timedOut) ? "uncertain" : result2.ok ? "succeeded" : "failed";
    step.finishedAt = (/* @__PURE__ */ new Date()).toISOString();
    step.evidence = result2.evidence;
    await request2.recordStep?.(step);
    return result2;
  } catch (error2) {
    step.state = "uncertain";
    step.finishedAt = (/* @__PURE__ */ new Date()).toISOString();
    await request2.recordStep?.(step);
    throw Object.assign(new Error(`Release step ${step.id} has an uncertain outcome: ${error2 instanceof Error ? error2.message : "execution error"}`), { code: "EXECUTION_UNCERTAIN" });
  }
}
async function deploy(request2, workspace, deployment, startedAt) {
  if (!deployment.verify.length || !deployment.steps.length) throw new Error("A deployment requires verification and deployment steps.");
  if (deployment.artifact?.mode !== "snapshot") throw new Error('Deployment recipe must select artifact.mode="snapshot" and consume the approved artifact from its working directory.');
  validateHealthVersion(deployment);
  const operation = request2.operation.kind === "deploy" ? request2.operation : void 0;
  if (operation?.expectedWorkspaceDigest && !operation.expectedArtifactDigest) throw new Error("The old verification receipt has no artifact identity. Reverify with the RC2 runner before deploying.");
  if (operation?.expectedArtifactDigest && !/^[a-f0-9]{64}$/u.test(operation.expectedArtifactDigest)) throw new Error("Invalid approved artifact digest.");
  for (const id of deployment.verify) if (!recipe(request2, id).verification) throw new Error("Deployment verification recipes must be explicitly marked verification.");
  for (const id of [...deployment.steps, ...deployment.rollback ?? []]) recipe(request2, id);
  const evidence = [], output2 = [];
  const before = await revision(workspace);
  if (operation?.expectedWorkspaceDigest && before.digest !== operation.expectedWorkspaceDigest || operation?.expectedArtifactDigest && before.artifactDigest !== operation.expectedArtifactDigest) {
    return { ok: false, output: "Source or compiled artifact changed after verification. Reverify the candidate before releasing.", evidence };
  }
  for (const id of deployment.verify) {
    const verified = await runRecipe(request2, workspace, recipe(request2, id));
    evidence.push(...verified.evidence);
    output2.push(`[verify ${id}]
${verified.output}`);
    if (!verified.ok) return { ok: false, output: output2.join("\n"), evidence };
  }
  const source2 = await revision(workspace);
  if (operation?.expectedWorkspaceDigest && source2.digest !== operation.expectedWorkspaceDigest || operation?.expectedArtifactDigest && source2.artifactDigest !== operation.expectedArtifactDigest) {
    return { ok: false, output: "Verification rebuilt a different source or artifact. A new verification receipt and approval are required.", evidence };
  }
  const staged = await stageArtifact(workspace.root, request2.signal);
  let effectDispatched = false;
  try {
    if (staged.manifest.digest !== source2.artifactDigest) return { ok: false, output: "Artifact changed while staging. No deployment step ran.", evidence };
    const previous = await checkHealth(request2, deployment, void 0, true);
    const previousArtifactDigest = previous.ok ? previous.artifactDigest : void 0;
    const detail = `Target: ${request2.target.id}
Workspace: ${request2.workspace ?? "."}
Release: ${deployment.label}
Source SHA256: ${source2.digest}
Artifact SHA256: ${staged.manifest.digest}
Files: ${staged.manifest.entries.filter((entry) => entry.kind === "file").length}; bytes: ${staged.manifest.bytes}
Previous running artifact: ${previousArtifactDigest ?? "not attested"}
Verification passed: ${deployment.verify.join(", ")}
Steps: ${deployment.steps.map((id) => JSON.stringify(recipe(request2, id).argv)).join("\n")}
Health: ${deployment.health.url}
Rollback on failure: ${(deployment.rollback ?? []).join(", ") || "not configured"}
Deployment commands consume the frozen artifact snapshot, not the mutable checkout.`;
    if (!await approval(request2, "deployment", `Deploy ${deployment.label}`, detail)) return { ...denied(), evidence };
    const current = await revision(workspace);
    if (current.digest !== source2.digest || current.artifactDigest !== staged.manifest.digest) return { ok: false, output: "Source or compiled artifact changed during release approval. No deployment step ran.", evidence };
    const environment = {
      YED1Z_ARTIFACT_ROOT: staged.root,
      YED1Z_ARTIFACT_DIGEST: staged.manifest.digest,
      YED1Z_ARTIFACT_MANIFEST: staged.manifestPath,
      YED1Z_PREVIOUS_ARTIFACT_DIGEST: previousArtifactDigest ?? ""
    };
    const frozen = new Workspace(staged.root, request2.signal);
    let ok = true, health, rollbackHealth;
    let rollback = "not-needed";
    for (const [index, id] of deployment.steps.entries()) {
      if ((await artifactManifest(staged.root, request2.signal)).digest !== staged.manifest.digest) throw Object.assign(new Error("A deployment recipe modified its immutable artifact input."), { code: "EXECUTION_UNCERTAIN" });
      effectDispatched = true;
      const step = await releaseStep(request2, frozen, deployment, "deploy", id, index, environment);
      evidence.push(...step.evidence);
      output2.push(`[deploy ${id}]
${step.output}`);
      if (step.evidence.some((item) => item.cancelled || item.timedOut)) return { ok: false, output: output2.join("\n") + "\nRelease interrupted; reconcile termination before rollback or retry.", evidence };
      if (!step.ok) {
        ok = false;
        break;
      }
    }
    if ((await artifactManifest(staged.root, request2.signal)).digest !== staged.manifest.digest) throw Object.assign(new Error("A deployment recipe modified its immutable artifact input."), { code: "EXECUTION_UNCERTAIN" });
    if (ok) {
      health = await checkHealth(request2, deployment, staged.manifest.digest);
      ok = health.ok;
      output2.push(health.output);
    }
    if (!ok) {
      rollback = deployment.rollback?.length ? "unverified" : "not-configured";
      const cleanupSignal = AbortSignal.timeout(9e4), cleanup = { ...request2, signal: cleanupSignal };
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
      targetId: request2.target.id,
      workspace: request2.workspace ?? ".",
      recipeId: deployment.id,
      startedAt,
      finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
      healthStatus: health?.status,
      healthUrl: deployment.health.url,
      rollback,
      cancelled: request2.signal.aborted,
      artifactDigest: staged.manifest.digest,
      sourceDigest: source2.digest,
      healthArtifactDigest: health?.artifactDigest,
      previousArtifactDigest,
      rollbackArtifactDigest: rollbackHealth?.artifactDigest,
      operationId: request2.operationId
    });
    return { ok, output: output2.join("\n").slice(-96e3), evidence, data: { artifact: staged.manifest, source: source2, previousArtifactDigest } };
  } catch (error2) {
    if (effectDispatched) throw Object.assign(new Error(`Deployment outcome requires reconciliation: ${error2 instanceof Error ? error2.message : "interrupted"}`), { code: "EXECUTION_UNCERTAIN" });
    throw error2;
  } finally {
    await staged.dispose();
  }
}

// src/execution/download-stage.ts
import { spawn as spawn3 } from "node:child_process";
import { constants as constants9, linkSync, lstatSync, statfsSync, unlinkSync } from "node:fs";
import { open as open8, stat } from "node:fs/promises";
import path17 from "node:path";
import { setTimeout as wait } from "node:timers/promises";

// src/execution/process-identity.ts
import { readFileSync, readdirSync } from "node:fs";
function processIdentity(pid) {
  try {
    const stat2 = readFileSync(`/proc/${pid}/stat`, "utf8"), tail = stat2.slice(stat2.lastIndexOf(") ") + 2).trim().split(/\s+/u);
    return readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim() + ":" + tail[19];
  } catch {
    return void 0;
  }
}
function processStillRunning(pid, identity2) {
  try {
    process.kill(pid, 0);
  } catch (cause) {
    return cause.code === "EPERM";
  }
  const current = processIdentity(pid);
  return !identity2 || !current || identity2 === current;
}
function processGroupStillRunning(groupId) {
  if (process.platform === "linux") {
    try {
      for (const entry of readdirSync("/proc")) {
        if (!/^\d+$/u.test(entry)) continue;
        try {
          const stat2 = readFileSync(`/proc/${entry}/stat`, "utf8"), tail = stat2.slice(stat2.lastIndexOf(") ") + 2).trim().split(/\s+/u);
          if (Number(tail[2]) === groupId && tail[0] !== "Z" && tail[0] !== "X") return true;
        } catch {
        }
      }
      return false;
    } catch {
    }
  }
  try {
    process.kill(process.platform === "win32" ? groupId : -groupId, 0);
    return true;
  } catch (cause) {
    return cause.code === "EPERM";
  }
}

// src/execution/download-stage.ts
var leaseMs = 45e3;
var heartbeatMs = 1e4;
var idleMs = 24 * 36e5;
var maxActive = 2;
var maxIdleBytes = 2 * DOWNLOAD_MAX_BYTES;
function ensure(condition, message = "Trasferimento sospeso. Verifica le autorizzazioni prima di riprendere.") {
  if (!condition) throw Object.assign(new Error(message), { name: "DownloadStageError" });
}
function init(j) {
  j.db.exec("CREATE TABLE IF NOT EXISTS download_stages(k TEXT PRIMARY KEY,body TEXT NOT NULL)");
}
function get(j, key) {
  const row = j.db.prepare("SELECT body FROM download_stages WHERE k=?").get(key);
  return row ? JSON.parse(String(row.body)) : void 0;
}
function put(j, row) {
  row.updated = Date.now();
  j.db.prepare("INSERT OR REPLACE INTO download_stages(k,body) VALUES(?,?)").run(row.key, JSON.stringify(row));
}
function stageFile(j, key) {
  ensure(/^[0-9a-f]{64}$/u.test(key));
  return path17.join(j.directory, key + ".part");
}
function live(stage) {
  return stage.phase === "starting" && stage.until > Date.now() || stage.phase === "running" && stage.pid && processStillRunning(stage.pid, stage.identity);
}
function sweep(j, key) {
  let count = 0, bytes = 0, idle = 0;
  for (const entry of j.db.prepare("SELECT body FROM download_stages ORDER BY json_extract(body,'$.updated') DESC").all()) {
    const row = JSON.parse(String(entry.body));
    if (live(row)) {
      count++;
      continue;
    }
    const receipt2 = j.get(row.operationId);
    if (row.key === key || receipt2?.state === "running" && processStillRunning(receipt2.runnerPid, receipt2.processIdentity)) continue;
    bytes += row.prefix.bytes;
    if (++idle <= 64 && bytes <= maxIdleBytes && row.updated + idleMs > Date.now() && receipt2?.state !== "succeeded") continue;
    try {
      unlinkSync(stageFile(j, row.key));
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    j.db.prepare("DELETE FROM download_stages WHERE k=?").run(row.key);
  }
  return count;
}
async function runDownloadWorker(j, target, key, epoch) {
  const file = stageFile(j, key);
  const check3 = () => {
    const row = get(j, key);
    ensure(row && row.epoch === epoch && row.until > Date.now() && row.generation === (target.runnerGeneration ?? 1));
    j.fence(row.generation);
    return row;
  };
  const claim = j.transaction(() => {
    const row = check3();
    ensure(row.phase === "starting" && row.op.sha256);
    checkDownload(target, row.op);
    row.phase = "running";
    row.pid = process.pid;
    row.identity = processIdentity(process.pid);
    ensure(row.identity);
    put(j, row);
    return row;
  });
  const abort = new AbortController();
  const timer = setInterval(() => {
    try {
      check3();
    } catch (e) {
      abort.abort(e);
    }
  }, 1e3);
  const update = (patch) => j.transaction(() => {
    const row = check3();
    ensure(row.phase === "running" && row.pid === process.pid);
    put(j, { ...row, ...patch });
  });
  const reserve = (through, written) => j.transaction(() => {
    const row = check3();
    ensure(row.phase === "running" && row.pid === process.pid);
    let free;
    try {
      const disk = statfsSync(j.directory);
      free = disk.bavail * disk.bsize - DOWNLOAD_FREE_RESERVE;
    } catch {
      return false;
    }
    for (const entry of j.db.prepare("SELECT body FROM download_stages WHERE k<>? AND json_extract(body,'$.phase')='running'").all(key)) {
      const other = JSON.parse(String(entry.body));
      if (live(other)) free -= Math.max(0, (other.reservedThrough ?? other.prefix.total ?? 0) - other.prefix.bytes);
    }
    if (!Number.isFinite(free) || through - written > free) return false;
    if (row.reservedThrough !== through) put(j, { ...row, reservedThrough: through });
    return true;
  });
  try {
    const handle = await open8(file, constants9.O_CREAT | constants9.O_RDWR | constants9.O_APPEND | constants9.O_NOFOLLOW | constants9.O_NONBLOCK, 384);
    try {
      const info = await handle.stat();
      ensure(info.isFile() && info.nlink === 1 && (info.mode & 63) === 0);
      await transfer(
        { target, signal: abort.signal, operation: claim.op, approve: async () => false },
        claim.op,
        handle,
        j.directory,
        void 0,
        { prefix: claim.prefix, reserve, save: (prefix) => update({ prefix }) }
      );
    } finally {
      await handle.close();
    }
    update({ phase: "ready" });
  } catch (e) {
    j.transaction(() => {
      const row = get(j, key);
      if (row?.epoch !== epoch || row.pid !== process.pid) return;
      row.phase = abort.signal.aborted || row.until <= Date.now() ? "paused" : "failed";
      row.message = e instanceof Error && e.name === "DownloadError" ? e.message : "Trasferimento interrotto. Nessun file pubblicato.";
      put(j, row);
    });
  } finally {
    clearInterval(timer);
  }
}
async function superviseDownload(j, request2, op, scope, identity2, folder, argv, authorize) {
  ensure(
    (await stat(folder)).dev === (await stat(j.directory)).dev,
    "Il registro privato del runner deve trovarsi sullo stesso volume della destinazione."
  );
  const { target, operationId, workspace, signal } = request2;
  ensure(operationId && op.sha256 && Object.keys(op).every((k) => ["kind", "path", "url", "sha256", "policyDigest"].includes(k)));
  const generation = target.runnerGeneration ?? 1;
  const key = sha256(JSON.stringify([
    scope,
    target.id,
    target.nodeId,
    target.resourceMachineId,
    target.workspaceRoot,
    workspace,
    identity2,
    op.path,
    op.url,
    op.sha256,
    op.policyDigest
  ]));
  const file = stageFile(j, key);
  init(j);
  const until = Date.now() + DOWNLOAD_DURATION_MS;
  let renewed = 0, reported = 0, starts = 0, lastBytes = 0, lastEpoch = 0;
  for (; ; ) {
    signal.throwIfAborted();
    const now2 = Date.now();
    ensure(now2 < until, "Durata massima del trasferimento raggiunta.");
    const renew = now2 - renewed >= heartbeatMs;
    if (renew) {
      await authorize();
      renewed = Date.now();
    }
    signal.throwIfAborted();
    let launch = false;
    const row = j.transaction(() => {
      j.fence(generation);
      const current = get(j, key);
      if (current?.operationId === operationId && current.phase === "failed") ensure(false, current.message);
      if (current?.operationId === operationId && current.phase === "ready") return current;
      if (current && live(current)) {
        if (current.operationId !== operationId || current.generation !== generation || current.until <= Date.now()) return;
        if (renew && current.phase === "running") {
          current.until = Math.min(until, renewed + leaseMs);
          put(j, current);
        }
        return current;
      }
      if (sweep(j, key) >= maxActive) return;
      ensure(++starts <= 3, "Il processo di trasferimento si \xE8 arrestato pi\xF9 volte. File parziale conservato.");
      const fresh = !current || current.phase === "failed" || current.updated + idleMs < Date.now() || !lstatSync(file, { throwIfNoEntry: false });
      if (fresh && current) {
        try {
          unlinkSync(file);
        } catch (e) {
          if (e.code !== "ENOENT") throw e;
        }
      }
      const stage = {
        key,
        operationId,
        op,
        generation,
        epoch: (current?.epoch ?? 0) + 1,
        phase: "starting",
        updated: now2,
        until: Math.min(until, renewed + leaseMs),
        prefix: fresh ? { bytes: 0, sha256: sha256("") } : current.prefix
      };
      j.bindDownloadStage(operationId, key);
      put(j, stage);
      launch = true;
      return stage;
    });
    if (row?.phase === "ready") {
      ensure(row.prefix.sha256 === op.sha256);
      return { file, bytes: row.prefix.bytes, confirm: async () => {
        await authorize();
        signal.throwIfAborted();
        const current = get(j, key);
        ensure(current?.operationId === operationId && current.epoch === row.epoch && current.phase === "ready" && current.generation === generation && Date.now() < until);
        renewed = Date.now();
      }, publish: (destination) => j.transaction(() => {
        j.fence(generation);
        signal.throwIfAborted();
        const current = get(j, key), receipt2 = j.get(operationId);
        ensure(current?.operationId === operationId && current.epoch === row.epoch && current.phase === "ready" && current.generation === generation && receipt2?.state === "running" && receipt2.runnerPid === process.pid && receipt2.downloadStage === key && Date.now() < Math.min(until, renewed + leaseMs));
        linkSync(file, destination);
      }) };
    }
    if (row && launch) {
      const child = spawn3(
        process.execPath,
        [
          ...process.execArgv,
          process.argv[1],
          "--config",
          argv[argv.indexOf("--config") + 1],
          "--target",
          target.id,
          "--download-worker",
          key,
          String(row.epoch)
        ],
        { detached: true, stdio: "ignore", env: cleanEnvironment() }
      );
      await new Promise((resolve, reject) => {
        child.once("spawn", resolve);
        child.once("error", reject);
      });
      child.unref();
    }
    if (now2 - reported >= 15e3) {
      const bytes = row?.prefix.bytes ?? 0;
      const elapsed = now2 - reported;
      const rate = row && row.epoch === lastEpoch && elapsed <= 45e3 && bytes > lastBytes ? (bytes - lastBytes) * 1e3 / elapsed / 1024 ** 2 : 0;
      request2.onEvent?.({ type: "execution", targetId: target.id, kind: "download", message: row ? "Download " + op.path + " \xB7 " + bytes + (row.prefix.total ? " / " + row.prefix.total : "") + " byte confermati" + (rate ? " \xB7 " + rate.toFixed(2) + " MiB/s" : "") : "Download " + op.path + " \xB7 in attesa di uno spazio libero" });
      reported = now2;
      lastBytes = bytes;
      lastEpoch = row?.epoch ?? 0;
    }
    await wait(row ? 500 : 1e3, void 0, { signal });
  }
}
function stopStage(j, operationId) {
  j.transaction(() => {
    const key = j.get(operationId)?.downloadStage;
    if (!key) return;
    const row = get(j, key);
    if (row?.operationId === operationId) put(j, { ...row, until: 0 });
  });
}
async function awaitStageStop(j, operationId) {
  const key = j.get(operationId)?.downloadStage;
  if (!key) return;
  const deadline = Date.now() + 2500;
  for (; ; ) {
    const row = get(j, key);
    if (row?.operationId !== operationId || !live(row)) return;
    ensure(Date.now() < deadline, "Stop richiesto. Attendo la conferma del runner.");
    await wait(100);
  }
}
function detachPublishedStage(j, operationId, destination) {
  j.transaction(() => {
    const key = j.get(operationId)?.downloadStage;
    if (!key) return;
    const row = get(j, key);
    if (row?.operationId !== operationId || row.phase !== "ready") return;
    const file = stageFile(j, key);
    const part = lstatSync(file, { throwIfNoEntry: false }), entry = lstatSync(destination, { throwIfNoEntry: false });
    if (part?.isFile() && part.nlink === 2 && entry?.isFile() && part.dev === entry.dev && part.ino === entry.ino)
      unlinkSync(file);
  });
}

// src/execution/download-receipt.ts
import path19 from "node:path";
import { constants as constants10 } from "node:fs";
import { lstat as lstat13, open as open9 } from "node:fs/promises";
import { createHash as createHash10 } from "node:crypto";

// src/execution/process-outcome.ts
function confirmedProcessStop(entries2, targetId, workspace, operationId, nativeServer = false) {
  const e = entries2?.[0];
  if (!targetId || !operationId || entries2?.length !== 1 || e?.kind !== "process" || e.uncertain || e.operationId !== operationId || e.targetId !== targetId || e.workspace !== (workspace || ".") || (nativeServer ? e.serverStopConfirmed !== true : e.sandboxStopConfirmed !== true) || e.recipeId || !(e.timedOut === true || e.cancelled === true) || !e.terminal?.command || !e.terminal.cwd || e.terminal.exitCode !== e.exitCode || !(Number.isInteger(e.exitCode) || e.exitCode === null && !!e.signal) || !(Date.parse(e.finishedAt) >= Date.parse(e.startedAt))) return;
  return e;
}

// src/execution/runner-journal.ts
import { DatabaseSync } from "node:sqlite";
import { chmodSync, mkdirSync, realpathSync } from "node:fs";
import path18 from "node:path";
function error(code, message) {
  return Object.assign(new Error(message), { code, effectDispatched: false });
}
function runnerReservation(target, resource, operation) {
  const leaf = boundedWritePath(operation);
  if (leaf) return { ...resource, path: path18.join(resource.path, leaf) };
  if (operation.kind !== "download") return resource;
  try {
    checkDownload(target, operation);
  } catch {
    throw error("RUNNER_REQUEST", "Download origin, path or policy does not match the authorized target.");
  }
  return { ...resource, path: path18.join(resource.path, operation.path) };
}
function runnerRequestDigest(target, workspace, intent, generation) {
  return sha256(JSON.stringify([target.id, target.nodeId, target.workspaceRoot, target.commands, target.deployments, workspace, intent, generation, ...target.workspaceSubdirectoriesOnly === true ? ["subdirectories-only"] : []]));
}
var journalTimeoutMs = 5e3;
function initializeJournal(db) {
  const deadline = performance.now() + journalTimeoutMs;
  const backoff = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
  const setup = [
    "PRAGMA journal_mode=WAL",
    "PRAGMA synchronous=FULL",
    "CREATE TABLE IF NOT EXISTS receipts (operation_id TEXT PRIMARY KEY, state TEXT NOT NULL, machine_id TEXT NOT NULL, workspace_path TEXT NOT NULL, body TEXT NOT NULL)",
    "CREATE INDEX IF NOT EXISTS receipts_resources ON receipts(machine_id,state)",
    "CREATE TABLE IF NOT EXISTS controller (id INTEGER PRIMARY KEY CHECK(id=1), generation INTEGER NOT NULL)"
  ];
  for (const sql of setup) {
    let delay2 = 2;
    for (; ; ) {
      const remaining = Math.max(0, Math.floor(deadline - performance.now()));
      db.exec("PRAGMA busy_timeout=" + Math.min(250, remaining));
      try {
        db.exec(sql);
        break;
      } catch (cause) {
        if (!(cause instanceof Error) || !("code" in cause) || cause.code !== "ERR_SQLITE_ERROR" || !("errcode" in cause) || typeof cause.errcode !== "number" || (cause.errcode & 255) !== 5) throw cause;
        const wait2 = Math.min(delay2, deadline - performance.now());
        if (wait2 <= 0) throw cause;
        Atomics.wait(backoff, 0, 0, wait2);
        if (performance.now() >= deadline) throw cause;
        delay2 = Math.min(50, delay2 * 2);
      }
    }
  }
  db.exec("PRAGMA busy_timeout=" + journalTimeoutMs);
}
var RunnerJournal = class {
  db;
  directory;
  constructor(directory, workspaceRoots) {
    if (!path18.isAbsolute(directory)) throw new Error("Runner state directory must be absolute.");
    mkdirSync(directory, { recursive: true, mode: 448 });
    const canonical = realpathSync(directory);
    this.directory = canonical;
    for (const configured of workspaceRoots) {
      const root = realpathSync(configured);
      if (canonical === root || canonical.startsWith(root.endsWith(path18.sep) ? root : root + path18.sep)) throw new Error("Runner state must be outside every editable workspace root.");
    }
    chmodSync(canonical, 448);
    const filename = path18.join(canonical, "receipts.sqlite");
    this.db = new DatabaseSync(filename);
    try {
      chmodSync(filename, 384);
      initializeJournal(this.db);
    } catch (cause) {
      this.db.close();
      throw cause;
    }
  }
  close() {
    this.db.close();
  }
  /** Every mutating operation is checked against the actual canonical resource,
   * including explicitly broad browsing namespaces. The journal is never a
   * project and cannot be moved inside one by selecting a parent or alias. */
  assertWorkspaceScope(target, workspaceResource, operation) {
    if (operation?.kind === "receive-upload" && (operation.workspaceRoot !== target.workspaceRoot || operation.boundedPath !== true))
      throw error("WORKSPACE_SCOPE", "Upload destination does not match the configured target.");
    if (operation?.kind === "receive-asset") {
      if (operation.workspaceRoot !== target.workspaceRoot)
        throw error("WORKSPACE_SCOPE", "Asset destination does not match the configured target.");
      for (const file of [operation.path, ...operation.manifestSha256 ? [operation.path + ".manifest.json"] : []])
        this.assertWorkspaceScope(target, workspaceResource, { kind: "write", boundedPath: true, path: file, content: "" });
      return;
    }
    const leaf = target.workspaceSubdirectoriesOnly && boundedWritePath(operation);
    const resource = leaf ? { ...workspaceResource, path: path18.resolve(workspaceResource.path, leaf) } : workspaceResource;
    const root = realpathSync(target.workspaceRoot);
    if (operation?.kind === "process" && operation.serverExecution?.mode === "native-v1" && operation.serverExecution.path === root && resource.path === root && target.workspaceSubdirectoriesOnly === true && root !== "/" && root !== this.directory && !root.startsWith(this.directory + path18.sep)) return;
    if (operation?.kind === "restart-service") {
      requireInfrastructureOperation(operation, target.infrastructure);
      if (target.workspaceSubdirectoriesOnly === true && resource.path === root && root !== this.directory && !root.startsWith(this.directory + path18.sep)) return;
    }
    if (target.workspaceSubdirectoriesOnly === true && (resource.path === root || !resource.path.startsWith(root.endsWith(path18.sep) ? root : root + path18.sep))) {
      throw error("WORKSPACE_SCOPE", "Select a project subdirectory; the server browsing root is not an editable workspace.");
    }
    if (workspaceResourcesOverlap(resource, { machineId: resource.machineId, path: this.directory })) {
      throw error("RUNNER_STATE_PROTECTED", "The selected workspace overlaps the persistent runner journal. Select a disjoint project directory.");
    }
  }
  transaction(fn) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result2 = fn();
      this.db.exec("COMMIT");
      return result2;
    } catch (cause) {
      this.db.exec("ROLLBACK");
      throw cause;
    }
  }
  get(operationId) {
    if (!validOperationId(operationId)) throw error("RUNNER_REQUEST", "Invalid durable operation ID.");
    const row = this.db.prepare("SELECT body FROM receipts WHERE operation_id=?").get(operationId);
    return row ? JSON.parse(row.body) : void 0;
  }
  put(receipt2) {
    this.db.prepare("INSERT INTO receipts(operation_id,state,machine_id,workspace_path,body) VALUES(?,?,?,?,?) ON CONFLICT(operation_id) DO UPDATE SET state=excluded.state,machine_id=excluded.machine_id,workspace_path=excluded.workspace_path,body=excluded.body").run(receipt2.operationId, receipt2.state, receipt2.resource.machineId, receipt2.resource.path, JSON.stringify(receipt2));
  }
  fence(generation) {
    if (!Number.isSafeInteger(generation) || generation < 1) throw error("RUNNER_GENERATION", "Invalid controller generation.");
    this.db.prepare("INSERT INTO controller(id,generation) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET generation=excluded.generation WHERE controller.generation<=excluded.generation").run(generation);
    const current = this.db.prepare("SELECT generation FROM controller WHERE id=1").get().generation;
    if (generation < current) throw error("RUNNER_FENCED", "This coordinator generation has been superseded.");
  }
  admit(operationId, target, workspace, operation, resource, generation, attachment) {
    if (!validOperationId(operationId)) throw error("RUNNER_REQUEST", "Protocol 2 requires a durable operation ID.");
    this.assertWorkspaceScope(target, resource, operation);
    const service = operation.kind === "restart-service" && target.infrastructure?.services?.[operation.resource];
    const serviceDigest = service ? sha256(JSON.stringify([service.user === true, service.unit])) : void 0;
    const intent = isRemoteGit(operation.kind) ? gitIntent(operation) : service ? [operation, infrastructurePolicyDigest(target.infrastructure)] : operation;
    const requestDigest = runnerRequestDigest(target, workspace, intent, generation);
    resource = runnerReservation(target, resource, operation);
    return this.transaction(() => {
      this.fence(generation);
      const existing = this.get(operationId);
      if (existing) {
        if (existing.requestDigest !== requestDigest || existing.downloadScope !== attachment?.scope) throw error("RUNNER_ID_CONFLICT", "Operation ID already names a different request or recipe.");
        if (serviceDigest) throw error("REMOTE_UNCERTAIN", "Service restart already submitted. Check the original receipt before continuing.");
        if (["succeeded", "failed", "denied"].includes(existing.state) && existing.result) return { receipt: existing, replay: true };
        if (attachment?.resume && existing.state === "running" && operation.kind === "download" && operation.sha256 && existing.resource.machineId === resource.machineId && existing.resource.path === resource.path) {
          if (processStillRunning(existing.runnerPid, existing.processIdentity))
            throw error("RUNNER_STILL_RUNNING", "Original download publisher still active.");
          existing.runnerPid = process.pid;
          existing.processIdentity = processIdentity(process.pid);
          existing.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
          this.put(existing);
          return { receipt: existing, replay: false };
        }
        throw error("REMOTE_UNCERTAIN", "This operation has already been dispatched. Inspect its durable receipt; it will not be executed again.");
      }
      if (attachment?.resume) throw error("RUNNER_NOT_FOUND", "Original download admission missing.");
      for (const row of this.db.prepare("SELECT operation_id,machine_id,workspace_path FROM receipts WHERE machine_id=? AND state IN ('running','uncertain')").all(resource.machineId)) {
        if (workspaceResourcesOverlap(resource, { machineId: row.machine_id, path: row.workspace_path }) || serviceDigest && this.get(row.operation_id)?.serviceDigest === serviceDigest) {
          throw error("RESOURCE_QUARANTINED", `Execution resource is reserved or uncertain (${row.operation_id}). Inspect and reconcile its receipt.`);
        }
      }
      const time = (/* @__PURE__ */ new Date()).toISOString();
      const receipt2 = { protocol: 2, operationId, requestDigest, resource, generation, state: "running", runnerPid: process.pid, processIdentity: processIdentity(process.pid), startedAt: time, updatedAt: time, steps: [], processes: [] };
      if (operation.kind === "process") receipt2.processGate = { targetId: target.id, workspace, ...operation.serverExecution && { nativeServer: true } };
      if (attachment) receipt2.downloadScope = attachment.scope;
      if (serviceDigest) receipt2.serviceDigest = serviceDigest;
      this.put(receipt2);
      return { receipt: receipt2, replay: false };
    });
  }
  downloadParent(operationId, identity2) {
    this.transaction(() => {
      const receipt2 = this.get(operationId);
      if (!receipt2 || receipt2.state !== "running" || receipt2.runnerPid !== process.pid || receipt2.downloadParentIdentity && (!receipt2.downloadScope || receipt2.downloadParentIdentity !== identity2))
        throw error("RUNNER_RECEIPT_STATE", "Missing or duplicate download admission.");
      this.fence(receipt2.generation);
      receipt2.downloadParentIdentity = identity2;
      receipt2.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      this.put(receipt2);
    });
  }
  bindDownloadStage(operationId, key) {
    const receipt2 = this.get(operationId);
    if (!receipt2 || receipt2.state !== "running" || !receipt2.downloadScope || receipt2.runnerPid !== process.pid || receipt2.downloadStage && receipt2.downloadStage !== key)
      throw error("RUNNER_RECEIPT_STATE", "Download publisher changed.");
    receipt2.downloadStage = key;
    receipt2.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    this.put(receipt2);
  }
  process(operationId, event) {
    this.transaction(() => {
      const receipt2 = this.get(operationId);
      if (!receipt2 || receipt2.state !== "running") throw error("RUNNER_RECEIPT_STATE", "No running operation for this process.");
      if (event.state === "started") this.fence(receipt2.generation);
      const entry = (receipt2.processes ??= []).find((item) => item.pid === event.pid);
      if (event.state === "started") {
        if (entry) throw error("RUNNER_PROCESS_REPLAY", "A process ID cannot be registered twice within one operation.");
        receipt2.processes.push({ pid: event.pid, identity: processIdentity(event.pid), startedAt: (/* @__PURE__ */ new Date()).toISOString() });
      } else if (entry) entry.closedAt = (/* @__PURE__ */ new Date()).toISOString();
      receipt2.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      this.put(receipt2);
    });
  }
  step(operationId, step) {
    this.transaction(() => {
      const receipt2 = this.get(operationId);
      if (!receipt2 || receipt2.state !== "running") throw error("RUNNER_RECEIPT_STATE", "No running operation for this release step.");
      this.fence(receipt2.generation);
      const index = receipt2.steps.findIndex((item) => item.id === step.id);
      if (index >= 0) {
        if (receipt2.steps[index].state !== "running") throw error("RUNNER_STEP_REPLAY", "A completed release step cannot be replayed.");
        receipt2.steps[index] = step;
      } else {
        if (step.state !== "running") throw error("RUNNER_STEP_STATE", "Persist the release step intent before its result.");
        receipt2.steps.push(step);
      }
      receipt2.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      this.put(receipt2);
    });
  }
  finish(operationId, result2, failure) {
    return this.transaction(() => {
      const receipt2 = this.get(operationId);
      if (!receipt2 || receipt2.state !== "running") throw error("RUNNER_RECEIPT_STATE", "No running operation to finish.");
      const gate = receipt2.processGate;
      const stopped = gate && result2?.ok === false && !result2.denied && !failure && confirmedProcessStop(result2.evidence, gate.targetId, gate.workspace, operationId, gate.nativeServer);
      const live2 = receipt2.processes.some((item) => processGroupStillRunning(item.pid));
      const settled = stopped && !live2 && receipt2.processes.length === 1 && !!receipt2.processes[0].closedAt && !processStillRunning(receipt2.processes[0].pid, receipt2.processes[0].identity) && !receipt2.steps.length;
      if (settled) receipt2.stopVerifiedAt = (/* @__PURE__ */ new Date()).toISOString();
      const incomplete = result2?.evidence.some((item) => item.uncertain || !settled && (item.cancelled || item.timedOut));
      receipt2.state = failure || incomplete || live2 || receipt2.steps.some((step) => step.state === "uncertain" || step.state === "running") ? "uncertain" : result2?.denied ? "denied" : result2?.ok ? "succeeded" : "failed";
      receipt2.result = result2;
      receipt2.error = failure instanceof Error ? failure.message.slice(0, 2e3) : failure ? String(failure).slice(0, 2e3) : void 0;
      receipt2.finishedAt = receipt2.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      for (const step of receipt2.steps) if (step.state === "running") step.state = "uncertain";
      this.put(receipt2);
      return receipt2;
    });
  }
  /** Recover an already closed, sandboxed process, including pre-upgrade
   * timeout receipts. A missing child, live process, ambiguous scope, lost
   * output or changed binding cannot prove termination. Never replay argv. */
  async stoppedProcess(operationId, targetId, workspace, resource, generation) {
    const initial = this.get(operationId);
    if (!initial?.processGate || !initial.result || initial.result.ok) return;
    if (!initial.stopVerifiedAt && !await noLiveCommandScopes()) return;
    return this.transaction(() => {
      this.fence(generation);
      const r = this.get(operationId);
      if (!r || r.operationId !== operationId || r.protocol !== 2 || r.generation !== generation || r.requestDigest !== initial.requestDigest || r.processGate?.targetId !== targetId || r.processGate.workspace !== workspace || r.resource.machineId !== resource.machineId || r.resource.path !== resource.path || !(r.state === "uncertain" || r.state === "failed" && r.stopVerifiedAt) || r.steps.length || r.error || !r.processIdentity || !r.finishedAt || r.processes.length !== 1 || !Number.isSafeInteger(r.runnerPid) || r.runnerPid <= 0 || processStillRunning(r.runnerPid, r.processIdentity)) return;
      const child = r.processes[0], result2 = r.result;
      if (!child.identity || !child.closedAt || !Number.isSafeInteger(child.pid) || child.pid <= 0 || processStillRunning(child.pid, child.identity) || processGroupStillRunning(child.pid) || !result2 || result2.ok !== false || result2.denied || result2.evidence.length !== 1 || (r.processGate.nativeServer ? !r.stopVerifiedAt || result2.data?.serverExecution !== "native-v1" : result2.data?.sandbox !== "linux-bwrap-v1")) return;
      const e = result2.evidence[0];
      if (e.operationId !== void 0 && e.operationId !== operationId || !(Date.parse(r.startedAt) <= Date.parse(e.startedAt) && Date.parse(e.startedAt) <= Date.parse(child.startedAt) && Date.parse(child.startedAt) <= Date.parse(child.closedAt) && Date.parse(child.closedAt) <= Date.parse(e.finishedAt) && Date.parse(e.finishedAt) <= Date.parse(r.finishedAt))) return;
      const evidence = r.processGate.nativeServer ? [e] : [{ ...e, operationId, sandboxStopConfirmed: true }];
      if (!confirmedProcessStop(evidence, targetId, workspace, operationId, r.processGate.nativeServer)) return;
      if (r.state === "uncertain") {
        r.state = "failed";
        r.updatedAt = r.stopVerifiedAt = (/* @__PURE__ */ new Date()).toISOString();
        this.put(r);
      }
      return { ...result2, evidence };
    });
  }
  /** The child cannot execute until process('started') has committed. Verify
   * the old executor and the empty launch history in the same write transaction.
   * Neither a missing receipt nor an unmarked legacy command is proof. */
  inspectProcess(operationId, targetId, workspace, resource, generation) {
    return this.transaction(() => {
      this.fence(generation);
      const receipt2 = this.get(operationId);
      if (!receipt2 || receipt2.protocol !== 2 || receipt2.operationId !== operationId || receipt2.generation !== generation || receipt2.processGate?.targetId !== targetId || receipt2.processGate.workspace !== workspace || receipt2.resource.machineId !== resource.machineId || receipt2.resource.path !== resource.path || receipt2.result || receipt2.steps.length || receipt2.processes.length || !receipt2.processIdentity || !Number.isSafeInteger(receipt2.runnerPid) || receipt2.runnerPid < 1 || processStillRunning(receipt2.runnerPid, receipt2.processIdentity)) return false;
      const actorId = "system:command-inspector";
      if (receipt2.state === "reconciled") return receipt2.reconciliation?.actorId === actorId && receipt2.reconciliation.outcome === "not_applied" && receipt2.reconciliation.executorStopped === true;
      if (receipt2.state !== "running" && receipt2.state !== "uncertain") return false;
      const at = (/* @__PURE__ */ new Date()).toISOString();
      receipt2.state = "reconciled";
      receipt2.updatedAt = at;
      receipt2.finishedAt ??= at;
      receipt2.reconciliation = {
        actorId,
        outcome: "not_applied",
        executorStopped: true,
        decidedAt: at,
        note: "Il runner si \xE8 fermato prima di autorizzare il processo. Nessun avvio registrato."
      };
      this.put(receipt2);
      return true;
    });
  }
  reconcile(operation, generation) {
    if (operation.executorStopped !== true || !["applied", "not_applied", "rolled_back"].includes(operation.outcome) || !operation.actorId || typeof operation.note !== "string" || operation.note.trim().length < 8 || operation.note.length > 12e3) throw error("RUNNER_RECONCILIATION", "Explicit executor stop confirmation, actor and observed evidence are required.");
    return this.transaction(() => {
      if (generation !== void 0) this.fence(generation);
      const receipt2 = this.get(operation.operationId);
      if (!receipt2) throw error("RUNNER_NOT_FOUND", "No receipt exists for that operation.");
      if (receipt2.state === "reconciled") {
        if (receipt2.reconciliation?.outcome === operation.outcome) return receipt2;
        throw error("RUNNER_RECEIPT_STATE", "This operation has already been reconciled with a different observed outcome.");
      }
      if (receipt2.state === "succeeded" && operation.outcome !== "applied" || receipt2.state === "denied" && operation.outcome !== "not_applied") throw error("RUNNER_RECEIPT_STATE", "Observed outcome conflicts with the durable completed receipt.");
      if (processStillRunning(receipt2.runnerPid, receipt2.processIdentity) || receipt2.processes?.some((item) => processGroupStillRunning(item.pid))) throw error("RUNNER_STILL_RUNNING", "The original runner or a recorded child process group is still alive. Stop or fence every executor before reconciliation.");
      if (["running", "uncertain"].includes(receipt2.state)) receipt2.state = "reconciled";
      receipt2.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      receipt2.reconciliation = { outcome: operation.outcome, note: operation.note.trim(), actorId: operation.actorId, executorStopped: true, decidedAt: receipt2.updatedAt };
      this.put(receipt2);
      return receipt2;
    });
  }
};

// src/execution/download-receipt.ts
function requireProof(condition, message, code = "RUNNER_RECONCILIATION") {
  if (!condition) throw Object.assign(new Error(message), { code, effectDispatched: false });
}
function sameFile(original, current) {
  return current?.isFile() && current.nlink === 1 && original.dev === current.dev && original.ino === current.ino && original.ctimeMs === current.ctimeMs && original.mtimeMs === current.mtimeMs && original.size === current.size;
}
async function inspectDownload(journal, target, workspace, op, generation, signal) {
  const { download, operationId, actorId } = op;
  requireProof(process.platform === "linux" && target.kind === "local" && download?.kind === "download" && workspace && path19.normalize(workspace) !== "." && !workbenchProtectedPath(workspace) && typeof actorId === "string" && actorId.trim() && actorId.length <= 256, "Richiesta di verifica download non valida.");
  checkDownload(target, download);
  const receipt2 = journal.get(operationId);
  requireProof(receipt2, "Ricevuta download non trovata.", "RUNNER_NOT_FOUND");
  const resource = await canonicalWorkspaceResource(target, workspace);
  journal.assertWorkspaceScope(target, resource, download);
  const destination = runnerReservation(target, resource, download);
  const { url, path: file, sha256: sha2562, policyDigest } = download;
  const matches = (intent) => receipt2.requestDigest === runnerRequestDigest(target, workspace, intent, receipt2.generation);
  requireProof(
    receipt2.resource.machineId === resource.machineId && (receipt2.resource.path === resource.path || receipt2.resource.path === destination.path) && (matches(download) || matches({ kind: "download", url, path: file, sha256: sha2562, policyDigest })),
    "La richiesta non corrisponde al download registrato.",
    "RUNNER_ID_CONFLICT"
  );
  const verifySuccess = receipt2.state === "succeeded" && !!receipt2.downloadScope;
  if (!verifySuccess && receipt2.state !== "running" && receipt2.state !== "uncertain") return receipt2;
  requireProof(
    !receipt2.processes?.length && !receipt2.steps.length && !processStillRunning(receipt2.runnerPid, receipt2.processIdentity),
    "Esecutore del download ancora attivo.",
    "RUNNER_STILL_RUNNING"
  );
  const parent = path19.dirname(download.path);
  const resolveParent = async () => {
    const root = await workspaceRoot(target.workspaceRoot, workspace);
    requireProof(root === resource.path, "Workspace del download cambiato.");
    return new Workspace(root, signal).resolve(parent);
  };
  const dir = await open9(await resolveParent(), constants10.O_DIRECTORY | constants10.O_NOFOLLOW | constants10.O_RDONLY);
  try {
    const original = await dir.stat();
    requireProof(receipt2.downloadParentIdentity ? receipt2.downloadParentIdentity === directoryIdentity(original) : original.birthtimeMs <= Date.parse(receipt2.startedAt) + 1, "La cartella del download \xE8 stata sostituita.");
    const file2 = path19.join("/proc/self/fd/" + dir.fd, path19.basename(download.path));
    const inspect2 = () => lstat13(file2).catch((e) => {
      if (e.code !== "ENOENT") throw e;
      return void 0;
    });
    if (receipt2.downloadStage) detachPublishedStage(journal, operationId, file2);
    const entry = await inspect2();
    requireProof(!verifySuccess || entry, "File confermato non pi\xF9 presente.");
    if (entry) {
      requireProof(
        download.sha256 && entry.isFile() && entry.nlink === 1 && entry.size > 0 && entry.size <= DOWNLOAD_MAX_BYTES,
        "Esiste un file che non pu\xF2 essere verificato automaticamente."
      );
      const handle = await open9(file2, constants10.O_RDONLY | constants10.O_NOFOLLOW | constants10.O_NONBLOCK);
      try {
        requireProof(sameFile(entry, await handle.stat()), "File del download cambiato.");
        const hash2 = createHash10("sha256");
        signal.throwIfAborted();
        for await (const chunk of handle.createReadStream({ signal, autoClose: false, highWaterMark: 1024 ** 2, end: entry.size - 1 })) hash2.update(chunk);
        requireProof(hash2.digest("hex") === download.sha256, "SHA-256 del file diverso da quello richiesto.");
      } finally {
        await handle.close();
      }
    }
    const current = await inspect2();
    requireProof(
      (entry ? sameFile(entry, current) : !current) && directoryIdentity(await lstat13(await resolveParent())) === directoryIdentity(original),
      "Percorso del download cambiato durante la verifica."
    );
    signal.throwIfAborted();
    if (verifySuccess) return receipt2;
    const note = "Verifica automatica, esecutore terminato. " + download.path + (entry ? " \xB7 " + entry.size + " byte \xB7 SHA-256 verificato " + download.sha256 : " \xB7 destinazione assente, nessun file pubblicato.");
    return journal.reconcile({
      kind: "reconcile_receipt",
      operationId,
      actorId,
      executorStopped: true,
      outcome: entry ? "applied" : "not_applied",
      note
    }, generation);
  } finally {
    await dir.close();
  }
}

// src/execution/asset-transfer.ts
import { randomUUID as randomUUID8 } from "node:crypto";

// src/media/files.ts
var MiB2 = 1024 ** 2;
var formats2 = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  glb: "model/gltf-binary",
  mp4: "video/mp4",
  ogv: "video/ogg",
  zip: "application/zip"
};
function describeFile(name, bytes, input) {
  const ext = name.split(".").at(-1).toLowerCase();
  const prefix = (start, length) => bytes.toString("latin1", start, start + length);
  const valid = ext === "png" ? prefix(0, 8) === "\x89PNG\r\n\n" && prefix(12, 4) === "IHDR" && bytes.length > 40 && prefix(bytes.length - 8, 4) === "IEND" && bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 0 && bytes.readUInt32BE(16) * bytes.readUInt32BE(20) <= 32e6 : ext === "glb" ? prefix(0, 4) === "glTF" && bytes.length >= 20 && bytes.readUInt32LE(4) === 2 && bytes.readUInt32LE(8) === bytes.length : input ? (ext === "jpg" || ext === "jpeg") && prefix(0, 3) === "\xFF\xD8\xFF" || ext === "webp" && prefix(0, 4) === "RIFF" && prefix(8, 4) === "WEBP" : ext === "mp4" ? prefix(4, 4) === "ftyp" : ext === "ogv" ? prefix(0, 4) === "OggS" : ext === "zip" && prefix(0, 4) === "PK";
  assert(valid && bytes.length <= 64 * MiB2, 422, "MEDIA_FORMAT", "File multimediale danneggiato o formato non supportato.");
  return { name, mime: formats2[ext], bytes: bytes.length, sha256: hash(bytes) };
}

// src/execution/asset-export.ts
import path20 from "node:path";
import { createHash as createHash11, randomUUID as randomUUID6 } from "node:crypto";
import { constants as constants11 } from "node:fs";
import { link as link2, lstat as lstat14, mkdir as mkdir6, open as open10, unlink as unlink2 } from "node:fs/promises";
import { isDeepStrictEqual as isDeepStrictEqual2 } from "node:util";
function assetDestination(destination, extension) {
  const name = relativePath(destination);
  assert(
    name.length <= 2048 && path20.posix.normalize(name) === name && !workbenchProtectedPath(name) && path20.posix.extname(name).toLowerCase() === "." + extension && !/[:<>?"|*\x00-\x1f\x7f]/u.test(name) && !name.split("/").some((part) => /[. ]$/u.test(part) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part)),
    403,
    "WORKSPACE_PATH",
    "Scegli un percorso relativo valido e mantieni l\u2019estensione originale."
  );
  return name;
}
function outputs(op) {
  assert(
    typeof op.jobId === "string" && /^media_[a-f0-9]{32,64}$/u.test(op.jobId) && typeof op.file?.name === "string" && typeof op.file.sha256 === "string" && /^[a-zA-Z0-9_-]{1,80}\.(png|glb|mp4|ogv|zip)$/u.test(op.file.name) && Number.isSafeInteger(op.file.bytes) && op.file.bytes > 0 && op.file.bytes <= 64 * 1024 ** 2 && /^[a-f0-9]{64}$/u.test(op.file.sha256) && (op.kind === "receive-asset" ? op.manifestSha256 === void 0 || typeof op.manifestSha256 === "string" && /^[a-f0-9]{64}$/u.test(op.manifestSha256) : op.manifest === void 0 || typeof op.manifest === "string" && op.manifest.length > 0 && Buffer.byteLength(op.manifest) <= 64 * 1024),
    400,
    "MEDIA_OUTPUT",
    "Ricevuta multimediale non valida."
  );
  const name = assetDestination(op.path, path20.posix.extname(op.file.name).slice(1));
  const manifestSha256 = op.kind === "receive-asset" ? op.manifestSha256 : op.manifest && sha256(op.manifest);
  return [{ path: name, beforeSha256: null, sha256: op.file.sha256 }, ...manifestSha256 ? [
    { path: name + ".manifest.json", beforeSha256: null, sha256: manifestSha256 }
  ] : []];
}
function assetApproval(op, targetId, workspace, identity2) {
  assert(typeof identity2 === "string" && /^[a-f0-9]{64}$/u.test(identity2), 409, "EDITOR_APPROVAL", "Identit\xE0 di destinazione non valida.");
  const files = outputs(op);
  const detail = [
    "Destinazione " + targetId,
    "Workspace " + workspace,
    "Cartella " + identity2,
    "Generazione " + op.jobId + " / " + op.file.name + " (" + op.file.bytes + " byte)",
    ...files.map((file) => "Crea " + file.path + " \xB7 SHA256 " + file.sha256),
    ...op.manifest ? [op.manifest] : []
  ].join("\n");
  return {
    kind: "write",
    title: "Esporta " + op.path,
    detail,
    targetId,
    workspace,
    digest: sha256(detail)
  };
}
async function publishAsset(request2, deliver, beforeEffect) {
  const { target, operation: op, signal, operationId, assertWritable } = request2;
  const files = outputs(op), startedAt = (/* @__PURE__ */ new Date()).toISOString();
  assert(target.kind === "local" && assertWritable && operationId, 403, "MEDIA_TARGET", "Destinazione non autorizzata.");
  const check3 = async () => {
    signal.throwIfAborted();
    await assertWritable();
    for (const file of files) await assertNarrowWorkspace(target, request2.workspace, { kind: "write", boundedPath: true, path: file.path, content: "" });
    signal.throwIfAborted();
  };
  await check3();
  const root = await workspaceRoot(target.workspaceRoot, request2.workspace), ws = new Workspace(root, signal);
  const rootId = directoryIdentity(await lstat14(root));
  const parent = path20.posix.dirname(op.path);
  const inspect2 = async () => {
    assert(
      await workspaceRoot(target.workspaceRoot, request2.workspace) === root && directoryIdentity(await lstat14(root)) === rootId,
      409,
      "MEDIA_FOLDER",
      "La cartella del progetto \xE8 cambiata."
    );
    for (const file of files) {
      const destination = await ws.resolve(file.path, true);
      const stat2 = await lstat14(destination).catch((error2) => {
        if (error2.code !== "ENOENT") throw error2;
      });
      assert(!stat2, 409, "MEDIA_EXISTS", "Destinazione gi\xE0 esistente. Scegli un nuovo nome per il file e il manifest.");
    }
    let current = parent;
    while (true) {
      try {
        const stat2 = await lstat14(await ws.resolve(current));
        assert(stat2.isDirectory(), 409, "MEDIA_FOLDER", "Scegli una cartella di destinazione.");
        return sha256(JSON.stringify([current, directoryIdentity(stat2)]));
      } catch (error2) {
        if (current === "." || error2.code !== "ENOENT") throw error2;
        current = path20.posix.dirname(current);
      }
    }
  };
  const identity2 = await inspect2();
  const delivery = await deliver(identity2);
  if (!delivery) return { ok: false, denied: true, evidence: [], output: "Esportazione non approvata.", data: { identity: identity2 } };
  const { bytes, manifest } = delivery;
  assert(
    isDeepStrictEqual2(outputs({ kind: "export-asset", path: op.path, jobId: op.jobId, file: op.file, manifest }), files),
    409,
    "MEDIA_DIGEST",
    "Manifest diverso dalla ricevuta originale."
  );
  assert(isDeepStrictEqual2(describeFile(op.file.name, bytes, false), op.file), 409, "MEDIA_DIGEST", "File diverso dalla ricevuta originale.");
  await check3();
  assert(await inspect2() === identity2, 409, "MEDIA_FOLDER", "La cartella \xE8 cambiata durante l\u2019approvazione.");
  const destinationFolder = await ws.resolve(parent, true);
  signal.throwIfAborted();
  beforeEffect?.();
  await mkdir6(destinationFolder, { recursive: true, mode: 448 });
  const folder = await ws.resolve(parent), folderId = directoryIdentity(await lstat14(folder));
  const contents = [bytes, ...manifest ? [Buffer.from(manifest)] : []];
  const staged = [];
  try {
    for (const [index, file] of files.entries()) {
      signal.throwIfAborted();
      const destination = await ws.resolve(file.path, true);
      const name = path20.join(folder, ".yed1z-" + randomUUID6() + ".tmp");
      const handle = await open10(name, "wx", 384);
      try {
        staged.push({ name, identity: directoryIdentity(await handle.stat()), destination });
        await handle.writeFile(contents[index], { signal });
        await handle.sync();
      } finally {
        await handle.close();
      }
    }
    await check3();
    for (const file of staged) {
      signal.throwIfAborted();
      const stat2 = await lstat14(file.name);
      assert(await ws.resolve(parent) === folder && directoryIdentity(await lstat14(folder)) === folderId && directoryIdentity(stat2) === file.identity && stat2.nlink === 1 && stat2.isFile(), 409, "MEDIA_CHANGED", "Destinazione cambiata.");
      await link2(file.name, file.destination);
    }
  } finally {
    for (const file of staged) {
      const stat2 = await lstat14(file.name).catch(() => void 0);
      if (stat2 && directoryIdentity(stat2) === file.identity) await unlink2(file.name);
    }
  }
  for (const [index, file] of files.entries()) {
    const handle = await open10(await ws.resolve(file.path), constants11.O_RDONLY | constants11.O_NONBLOCK | (constants11.O_NOFOLLOW ?? 0));
    try {
      const stat2 = await handle.stat();
      assert(stat2.isFile() && stat2.nlink === 1 && directoryIdentity(stat2) === staged[index].identity && stat2.size === contents[index].length, 409, "EXECUTION_UNCERTAIN", "File esportato non verificabile.");
      const digest3 = createHash11("sha256");
      signal.throwIfAborted();
      for await (const chunk of handle.createReadStream({ signal, autoClose: false, end: stat2.size - 1 })) digest3.update(chunk);
      const saved = await lstat14(await ws.resolve(file.path));
      assert(directoryIdentity(saved) === staged[index].identity && saved.nlink === 1 && saved.ctimeMs === stat2.ctimeMs && digest3.digest("hex") === file.sha256, 409, "EXECUTION_UNCERTAIN", "Contenuto esportato non verificabile.");
    } finally {
      await handle.close();
    }
  }
  const output2 = files.map((file) => `Creato ${file.path} \xB7 SHA256 ${file.sha256}`).join("\n");
  return {
    ok: true,
    output: output2,
    data: { fileChanges: files },
    changedFiles: files.map((file) => file.path),
    evidence: [{
      kind: "export-asset",
      operationId,
      targetId: target.id,
      workspace: request2.workspace ?? ".",
      startedAt,
      finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
      outputSha256: sha256(output2)
    }]
  };
}

// src/execution/explorer-upload.ts
import { lstat as lstat16 } from "node:fs/promises";

// src/shared/explorer-upload.ts
var MAX_EXPLORER_UPLOAD_BYTES = 5 * 1024 * 1024;

// src/execution/upload-file.ts
import { randomUUID as randomUUID7 } from "node:crypto";
import { constants as constants12 } from "node:fs";
import { link as link3, lstat as lstat15, open as open11, realpath as realpath13, unlink as unlink3 } from "node:fs/promises";
import path21 from "node:path";

// src/shared/folder-name.ts
function validFolderName(value2) {
  return typeof value2 === "string" && value2.length > 0 && value2.length <= 120 && value2 === value2.trim() && !/[<>:"/\\|?*\p{Cc}]/u.test(value2) && !value2.endsWith(".") && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(value2);
}

// src/execution/upload-file.ts
function assertUploadDestination(parent, name) {
  assert(
    typeof parent === "string" && parent.length <= 4096 && path21.isAbsolute(parent) && path21.resolve(parent) === parent && !/[\0\r\n]/u.test(parent) && Buffer.from(parent).toString() === parent && (process.platform === "win32" || !parent.includes("\\")),
    400,
    "UPLOAD_NAME",
    "Select an absolute folder from Explorer."
  );
  assert(validFolderName(name) && Buffer.byteLength(name) <= 255 && Buffer.from(name).toString() === name && path21.join(parent, name).length <= 4096, 400, "UPLOAD_NAME", "Choose a single portable filename.");
  assert(!workbenchProtectedPath(path21.join(parent, name)), 403, "PROTECTED_PATH", "This location is protected.");
}
var changed = () => new AppError(409, "WORKSPACE_CHANGED", "The destination changed. Refresh Explorer.");
var conflict = () => new AppError(409, "FILE_EXISTS", "An entry with that name already exists.");
var failed = () => new AppError(409, "UPLOAD_FAILED", "Could not save this file. Check the destination and permissions.");
async function createUploadFile(parent, name, bytes, digest3, assertWritable, signal) {
  assertUploadDestination(parent, name);
  assert(
    Buffer.isBuffer(bytes) && bytes.length <= MAX_EXPLORER_UPLOAD_BYTES && sha256(bytes) === digest3,
    400,
    "UPLOAD_DATA",
    "The uploaded file does not match the authorized bytes."
  );
  signal?.throwIfAborted();
  const identity2 = async () => {
    const entry = await lstat15(parent).catch(() => void 0);
    if (!entry?.isDirectory() || entry.isSymbolicLink() || await realpath13(parent).catch(() => void 0) !== parent) throw changed();
    return directoryIdentity(entry);
  };
  const original = await identity2();
  const check3 = async () => {
    await assertWritable();
    if (await identity2() !== original) throw changed();
    signal?.throwIfAborted();
  };
  await check3();
  const directory = process.platform === "linux" ? await open11(parent, constants12.O_RDONLY | constants12.O_DIRECTORY | constants12.O_NOFOLLOW).catch(() => {
    throw changed();
  }) : void 0;
  const base = directory ? "/proc/self/fd/" + directory.fd : parent;
  const temporary = path21.join(base, ".yed1z-upload-" + randomUUID7() + ".tmp"), destination = path21.join(base, name);
  let published = false;
  try {
    if (directory && directoryIdentity(await directory.stat()) !== original) throw changed();
    const exists = await lstat15(destination).catch((error2) => {
      if (error2.code !== "ENOENT") throw error2;
    });
    if (exists) throw conflict();
    const file = await open11(temporary, "wx+", 384);
    try {
      const inode = await file.stat();
      const owns = async (location) => {
        const current = await lstat15(location).catch(() => void 0);
        return current?.isFile() && current.dev === inode.dev && current.ino === inode.ino;
      };
      try {
        await file.writeFile(bytes, { signal });
        await file.sync();
        await check3();
        const verified = Buffer.alloc(bytes.length);
        let offset = 0;
        while (offset < verified.length) {
          const { bytesRead } = await file.read(verified, offset, verified.length - offset, offset);
          if (!bytesRead) throw failed();
          offset += bytesRead;
        }
        if (sha256(verified) !== digest3) throw failed();
        const ready = await file.stat();
        if (ready.nlink !== 1 || ready.size !== bytes.length || !await owns(temporary) || await identity2() !== original) throw changed();
        signal?.throwIfAborted();
        await link3(temporary, destination).catch((error2) => {
          if (error2.code === "EEXIST") throw conflict();
          throw error2;
        });
        published = true;
        if (!await owns(destination) || await identity2() !== original) throw changed();
        return { path: path21.join(parent, name), bytes: bytes.length, sha256: digest3 };
      } finally {
        if (await owns(temporary)) await unlink3(temporary);
      }
    } finally {
      await file.close();
    }
  } catch (error2) {
    if (published) throw new AppError(409, "UPLOAD_UNCERTAIN", "The file was linked but confirmation failed. Refresh Explorer before retrying.");
    if (error2 instanceof AppError) throw error2;
    throw failed();
  } finally {
    await directory?.close().catch(() => {
    });
  }
}

// src/execution/explorer-upload.ts
var UPLOAD_CAPABILITY = "workbench-upload-v1";
function uploadApproval(operation, targetId, workspace, identity2) {
  assertUploadDestination(operation.parent, operation.path);
  assert(
    typeof identity2 === "string" && /^[a-f0-9]{64}$/u.test(identity2) && identity2 === operation.directoryIdentity,
    409,
    "WORKSPACE_CHANGED",
    "The destination folder changed."
  );
  const { file } = operation;
  assert(
    Object.keys(operation).every((key) => ["kind", "workspaceRoot", "parent", "path", "boundedPath", "machineIdentity", "directoryIdentity", "file"].includes(key)) && operation.boundedPath === true && Number.isSafeInteger(file?.bytes) && Object.keys(file).every((key) => key === "bytes" || key === "sha256") && file.bytes >= 0 && file.bytes <= MAX_EXPLORER_UPLOAD_BYTES && typeof file.sha256 === "string" && /^[a-f0-9]{64}$/u.test(file.sha256),
    400,
    "UPLOAD_DATA",
    "Invalid upload metadata."
  );
  const detail = JSON.stringify([
    UPLOAD_CAPABILITY,
    targetId,
    workspace,
    operation.workspaceRoot,
    operation.parent,
    operation.machineIdentity,
    identity2,
    operation.path,
    file.bytes,
    file.sha256
  ]);
  return { kind: "write", title: "Upload file", detail, targetId, workspace, digest: sha256(detail) };
}
async function publishUpload(request2, deliver, published) {
  const { target, workspace = ".", operation, operationId, signal } = request2, startedAt = now();
  const check3 = async () => {
    signal.throwIfAborted();
    assert(target.kind === "local" && target.workspaceRoot === operation.workspaceRoot && operationId && /^upload_[a-f0-9]{32}$/u.test(operationId) && request2.assertWritable, 409, "WORKSPACE_CHANGED", "Upload target mismatch.");
    await request2.assertWritable();
    await assertNarrowWorkspace(target, workspace, operation);
    const parent = await workspaceRoot(target.workspaceRoot, workspace);
    assert(parent === operation.parent && await machineFingerprint() === operation.machineIdentity && directoryIdentity(await lstat16(parent)) === operation.directoryIdentity, 409, "WORKSPACE_CHANGED", "The upload destination changed.");
  };
  try {
    uploadApproval(operation, target.id, workspace, operation.directoryIdentity);
    await check3();
    const delivery = await deliver(operation.directoryIdentity);
    assert(
      delivery && delivery.manifest === void 0 && delivery.bytes.length === operation.file.bytes,
      403,
      "FORBIDDEN",
      "Upload authorization or content changed."
    );
    const data = await createUploadFile(operation.parent, operation.path, delivery.bytes, operation.file.sha256, check3, signal);
    published?.();
    return { ok: true, output: "File uploaded.", data, changedFiles: [operation.path], evidence: [
      { kind: operation.kind, operationId, targetId: target.id, workspace, startedAt, finishedAt: now(), outputSha256: data.sha256 }
    ] };
  } catch (error2) {
    if (error2 instanceof AppError && error2.code === "UPLOAD_UNCERTAIN") {
      published?.();
      throw error2;
    }
    const code = error2 instanceof AppError ? error2.code : "UPLOAD_FAILED";
    return { ok: false, output: "Upload failed.", data: { code }, evidence: [] };
  }
}

// src/execution/asset-transfer.ts
var ASSET_TRANSFER = "asset-export-v1";
var chunkSize = 192 * 1024;
var AssetReceiver = class {
  handler;
  accept(frame) {
    if (!this.handler) throw new Error("Unexpected asset frame.");
    this.handler(frame);
  }
  // Both publishers validate their own size limit and destination before
  // accepting any bytes. Only Explorer can create an empty file.
  receive(operation, target, workspace, operationId, identity2, signal, send) {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const id = randomUUID8(), size = operation.file.bytes;
      let bytes = operation.kind === "receive-upload" && size === 0 ? Buffer.alloc(0) : void 0, offset = 0;
      const cleanup = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
        this.handler = void 0;
      };
      const cancel = () => {
        cleanup();
        resolve(void 0);
      };
      const timer = setTimeout(cancel, RUNNER_APPROVAL_MS);
      signal.addEventListener("abort", cancel, { once: true });
      this.handler = (frame) => {
        try {
          if (frame.id !== id) throw new Error("Invalid asset correlation.");
          if (frame.type === "asset-chunk") {
            const expected = Math.min(chunkSize, size - offset);
            if (!expected || offset !== frame.offset || typeof frame.base64 !== "string" || frame.base64.length !== 4 * Math.ceil(expected / 3)) throw new Error("Invalid asset chunk.");
            const chunk = Buffer.from(frame.base64, "base64");
            if (chunk.length !== expected || chunk.toString("base64") !== frame.base64) throw new Error("Invalid asset encoding.");
            bytes ??= Buffer.alloc(size);
            chunk.copy(bytes, offset);
            offset += chunk.length;
            return;
          }
          if (frame.type !== "asset-decision") throw new Error("Invalid asset response.");
          if (frame.approved === false) {
            if (frame.withdrawn === true) throw new Error("Autorizzazione o risultato multimediale cambiato. Nessun file salvato.");
            return cancel();
          }
          const manifest = frame.manifest;
          if (frame.approved !== true || !bytes || offset !== size || manifest !== void 0 && typeof manifest !== "string")
            throw new Error("Incomplete asset transfer.");
          if (operation.kind === "receive-upload" && manifest !== void 0) throw new Error("Unexpected upload manifest.");
          const approved = operation.kind === "receive-upload" ? uploadApproval(operation, target.id, workspace, identity2) : assetApproval({ kind: "export-asset", file: operation.file, path: operation.path, jobId: operation.jobId, manifest }, target.id, workspace, identity2);
          if (approved.digest !== frame.digest) throw new Error("Asset approval mismatch.");
          cleanup();
          resolve({ bytes, manifest });
        } catch (error2) {
          cleanup();
          reject(error2);
        }
      };
      send({ type: "asset-request", id, operationId, targetId: target.id, workspaceRoot: target.workspaceRoot, workspace, identity: identity2 });
    });
  }
};

// src/execution/runner.ts
async function startRunner(argv = process.argv.slice(2)) {
  const configIndex = argv.indexOf("--config"), targetIndex = argv.indexOf("--target");
  if (configIndex < 0 || targetIndex < 0 || !argv[configIndex + 1] || !argv[targetIndex + 1]) throw new Error("Runner requires --config and --target.");
  const loadConfig = async () => {
    const raw = await readFile3(argv[configIndex + 1], "utf8");
    if (Buffer.byteLength(raw) > 1e6) throw new Error("Node configuration exceeds limit.");
    return JSON.parse(raw);
  };
  const config = await loadConfig();
  const configured = config.targets?.find((target2) => target2.id === argv[targetIndex + 1]);
  if (!configured) throw new Error("Execution target not present in the node configuration.");
  const target = { ...configured, kind: "local", runnerStateDirectory: configured.runnerStateDirectory ?? config.stateDirectory ?? path22.join(os5.homedir(), ".local", "share", "yed1z-runner") };
  const generation = configured.runnerGeneration ?? 1;
  if (!Number.isSafeInteger(generation) || generation < 1) throw new Error("Invalid configured runner generation.");
  const controller = new AbortController();
  let started = false, finished = false, negotiated = false;
  let infrastructureBinding;
  const assertBinding = (current) => {
    const matches = current.targets?.filter((item) => item.id === target.id);
    if (matches?.length !== 1 || (matches[0].runnerGeneration ?? 1) !== generation || matches[0].workspaceSubdirectoriesOnly !== configured.workspaceSubdirectoriesOnly || (matches[0].runnerStateDirectory ?? current.stateDirectory) !== (configured.runnerStateDirectory ?? config.stateDirectory) || matches[0].resourceMachineId !== configured.resourceMachineId || infrastructureAgreement(matches[0]) !== infrastructureBinding)
      throw Object.assign(new Error("Infrastructure target or policy mismatch."), { code: "INFRA_POLICY", effectDispatched: false });
  };
  const checkInfrastructure = async () => {
    const current = await loadConfig().catch(() => {
      throw new Error("Infrastructure configuration unavailable.");
    });
    assertBinding(current);
    getJournal().fence(generation);
  };
  let journal;
  const getJournal = () => journal ??= new RunnerJournal(configured.runnerStateDirectory ?? config.stateDirectory ?? path22.join(os5.homedir(), ".local", "share", "yed1z-runner"), (config.targets ?? []).filter((item) => item.workspaceSubdirectoriesOnly !== true).map((item) => item.workspaceRoot));
  const durable = process.platform === "linux" && configured.workspaceDurableDownloads === true && !!configured.workspaceDownloadHosts?.length;
  const worker = argv.indexOf("--download-worker");
  if (worker >= 0) {
    if (!durable) throw new Error("Durable downloads disabled.");
    const state = getJournal();
    try {
      await runDownloadWorker(state, target, argv[worker + 1], Number(argv[worker + 2]));
    } finally {
      state.close();
    }
    return;
  }
  let publisher, stopped = false;
  const pending = /* @__PURE__ */ new Map();
  const assets = new AssetReceiver();
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const send = (frame) => process.stdout.write(JSON.stringify(frame) + "\n");
  const cancel = () => {
    controller.abort(new Error("Control-plane connection closed."));
    for (const resolve of pending.values()) resolve(false);
    pending.clear();
  };
  process.once("SIGTERM", cancel);
  process.once("SIGINT", cancel);
  process.once("SIGHUP", cancel);
  process.stdout.once("error", cancel);
  rl.on("close", () => {
    if (!finished) cancel();
  });
  try {
    await new Promise((resolve, reject) => {
      const complete = (result2, missing) => {
        finished = true;
        send({ type: "result", result: result2, missing });
        rl.close();
        process.stdin.pause();
        resolve();
      };
      const fail = (cause) => {
        finished = true;
        cancel();
        rl.close();
        process.stdin.pause();
        reject(cause);
      };
      rl.on("line", (line) => {
        if (finished) return;
        if (Buffer.byteLength(line) > 2e6) {
          fail(new Error("Runner frame exceeds limit."));
          return;
        }
        let frame;
        try {
          const value2 = JSON.parse(line);
          if (!value2 || typeof value2 !== "object" || Array.isArray(value2)) throw new Error("Invalid runner frame.");
          frame = value2;
        } catch (error2) {
          fail(error2);
          return;
        }
        if (frame.type === "stop-download" && publisher && frame.operationId === publisher) {
          stopped = true;
          try {
            stopStage(getJournal(), publisher);
          } catch (e) {
            fail(e);
            return;
          }
          cancel();
          return;
        }
        if (frame.type === "asset-chunk" || frame.type === "asset-decision") {
          try {
            assets.accept(frame);
          } catch (error2) {
            fail(error2);
          }
          return;
        }
        if (frame.type === "approval" && typeof frame.id === "string") {
          pending.get(frame.id)?.(frame.approved === true);
          return;
        }
        if (frame.type === "hello" && !negotiated && !started) {
          try {
            if (frame.protocol !== 2 || frame.generation !== generation) throw Object.assign(new Error("Runner protocol or configured controller generation differs. Upgrade both ends before dispatch."), { code: "RUNNER_PROTOCOL_REQUIRED", effectDispatched: false });
            if (frame.infrastructureBinding !== void 0) {
              if (typeof frame.infrastructureBinding !== "string" || Object.keys(frame).some((key) => !["type", "protocol", "generation", "infrastructureBinding"].includes(key)))
                throw new Error("Invalid infrastructure negotiation.");
              infrastructureBinding = frame.infrastructureBinding;
              assertBinding(config);
            }
            getJournal().fence(generation);
            negotiated = true;
            send({ type: "hello", protocol: 2, generation, infrastructureBinding, capabilities: [...supportsServerCommand() ? [serverCapability] : [], APPROVAL_CAPABILITY, ASSET_TRANSFER, UPLOAD_CAPABILITY, "durable-receipts", ...durable ? ["workspace-download-resume-v1"] : [], ...target.workspaceDownloadHosts?.length ? ["workspace-download-v1", "inspect-download-v1"] : [], "workspace-admission", "artifact-snapshot", "version-health", "step-receipts", "remote-git-v1", "workbench-read", adminExplorerCapability, "workbench-scan", "workbench-trash", fileTrashCapability, "create-directory", "managed-worktrees-v1", "workbench-folder-create", "terminal-inspection-v1", "bounded-workbench-write-v1", fileReservationCapability, fileInspectionCapability, "controlled-process-v1", "inspect-process-v1", "workbench-scan-path-v1", "chat-destination-v1", "command-capability-v1", "infrastructure-inventory-v1", ...infrastructureBinding ? ["infrastructure-v1"] : []] });
          } catch (error2) {
            fail(error2);
          }
          return;
        }
        if (frame.type !== "start" || started) {
          fail(new Error("Expected exactly one start frame."));
          return;
        }
        started = true;
        if (typeof frame.workspace !== "string" || !frame.operation || typeof frame.operation !== "object") {
          fail(new Error("Invalid execution request."));
          return;
        }
        const operation = frame.operation, mutating = isWorkspaceMutation(operation.kind);
        const infrastructure = isInfrastructureOperation(operation);
        if (infrastructure !== Boolean(infrastructureBinding) || !negotiated && (mutating || ["receipt", "reconcile_receipt", "inspect_process", "inspect_download", "hash-file"].includes(operation.kind)) || negotiated && frame.protocol !== 2) {
          fail(Object.assign(new Error("Protocol 2 negotiation is required before mutations or receipt control, and before file hashing. No effect was dispatched."), { code: "RUNNER_PROTOCOL_REQUIRED", effectDispatched: false }));
          return;
        }
        const attachment = durable && operation.kind === "download" && operation.sha256 && typeof frame.downloadScope === "string" && /^[a-f0-9]{64}$/u.test(frame.downloadScope) ? { scope: frame.downloadScope, resume: frame.resumeDownload === true } : void 0;
        if (!attachment && (frame.downloadScope !== void 0 || frame.resumeDownload !== void 0)) {
          fail(new Error("Invalid download assignment."));
          return;
        }
        let downloadApproved = false;
        const approve = (approval2, lease = false) => new Promise((approvalResolve) => {
          const id = randomUUID9();
          const cleanup = (allowed) => {
            clearTimeout(timer);
            pending.delete(id);
            controller.signal.removeEventListener("abort", abort);
            const granted = allowed && !controller.signal.aborted;
            if (operation.kind === "download" && granted) downloadApproved = true;
            approvalResolve(granted);
          };
          const abort = () => cleanup(false), timer = setTimeout(() => cleanup(false), lease ? 25e3 : RUNNER_APPROVAL_MS);
          pending.set(id, cleanup);
          controller.signal.addEventListener("abort", abort, { once: true });
          send({ type: lease ? "download-lease" : "approval", id, approval: approval2 });
          if (controller.signal.aborted) abort();
        });
        const workspace = frame.workspace;
        void (async () => {
          if (infrastructure) {
            if (Object.keys(frame).some((key) => !["type", "protocol", "operationId", "workspace", "operation"].includes(key)) || !validOperationId(frame.operationId))
              throw Object.assign(new Error("Invalid infrastructure frame."), { code: "RUNNER_REQUEST", effectDispatched: false });
            requireInfrastructureOperation(operation, target.infrastructure);
          }
          if (operation.kind === "inspect_process") {
            const resource = await canonicalWorkspaceResource(target, workspace);
            const same2 = isDeepStrictEqual3(operation.resource, resource);
            const notStarted = same2 && getJournal().inspectProcess(operation.operationId, target.id, workspace, resource, generation);
            const stopped2 = same2 && !notStarted && operation.includeStopped ? await getJournal().stoppedProcess(operation.operationId, target.id, workspace, resource, generation) : void 0;
            complete({
              ok: notStarted || !!stopped2,
              output: notStarted ? "Comando non avviato." : stopped2 ? "Arresto confermato." : "Esito da verificare.",
              evidence: [],
              data: { notStarted, operationId: operation.operationId, generation, targetId: target.id, workspace, resource, ...stopped2 && { stopped: stopped2 } }
            });
            return;
          }
          if (operation.kind === "receipt" || operation.kind === "reconcile_receipt" || operation.kind === "inspect_download") {
            const receipt2 = operation.kind === "inspect_download" ? await inspectDownload(getJournal(), target, workspace, operation, generation, controller.signal) : operation.kind === "receipt" ? getJournal().get(operation.operationId) : getJournal().reconcile(operation, generation);
            complete({ ok: Boolean(receipt2), output: receipt2 ? `Operation ${receipt2.operationId}: ${receipt2.state}` : "Operation receipt not found.", data: receipt2 ?? null, evidence: [] });
            return;
          }
          let admitted = false, publishingAsset = false;
          const operationId = typeof frame.operationId === "string" ? frame.operationId : void 0;
          try {
            if (mutating) {
              if (!validOperationId(operationId)) throw Object.assign(new Error("Mutating operations require a durable operation ID."), { code: "RUNNER_REQUEST", effectDispatched: false });
              const admission = getJournal().admit(operationId, target, workspace, operation, await canonicalWorkspaceResource(target, workspace), generation, attachment);
              if (admission.replay && attachment?.resume && operation.kind === "download") {
                if (admission.receipt.state === "succeeded") await inspectDownload(
                  getJournal(),
                  target,
                  workspace,
                  { kind: "inspect_download", operationId, actorId: "system:download-inspector", download: operation },
                  generation,
                  controller.signal
                );
                complete(admission.receipt.result);
                return;
              }
              if (admission.replay) {
                complete({ ...admission.receipt.result, data: { result: admission.receipt.result?.data, receipt: { operationId, state: admission.receipt.state, replayed: true } } });
                return;
              }
              admitted = true;
              if (attachment) publisher = operationId;
            }
            const request2 = {
              target,
              workspace,
              operation,
              operationId,
              signal: controller.signal,
              approve: (proposal) => approve(proposal),
              assertReadable: infrastructure ? checkInfrastructure : operation.kind === "hash-file" ? async () => {
                const current = await loadConfig();
                const matches = current.targets?.filter((item) => item.id === target.id);
                if (matches?.length !== 1 || !isDeepStrictEqual3(matches[0], configured) || current.stateDirectory !== config.stateDirectory) throw new Error("File inspection target changed.");
              } : void 0,
              assertWritable: negotiated ? async () => {
                if (operation.kind === "process" && operation.serverExecution || operation.kind === "receive-upload" || operation.kind === "trash-workbench-entry" && operation.boundedPath) {
                  const current = await loadConfig();
                  const bindings = current.targets?.filter((item) => item.id === target.id);
                  if (bindings?.length !== 1 || !isDeepStrictEqual3(bindings[0], configured) || config.stateDirectory !== current.stateDirectory)
                    throw new Error("Server configuration changed.");
                }
                if (attachment) {
                  const receipt2 = getJournal().get(operationId);
                  const current = await loadConfig();
                  const matches = current.targets?.filter((item) => item.id === target.id);
                  if (matches?.length !== 1 || !isDeepStrictEqual3(matches[0], configured) || current.stateDirectory !== config.stateDirectory || receipt2?.state !== "running" || receipt2.runnerPid !== process.pid || receipt2.downloadScope !== attachment.scope)
                    throw new Error("Download assignment or configuration changed.");
                }
                if (infrastructure) await checkInfrastructure();
                else getJournal().fence(generation);
                const resource = await canonicalWorkspaceResource(target, workspace);
                getJournal().assertWorkspaceScope(target, resource, operation);
                if (admitted && operationId) {
                  const original = getJournal().get(operationId)?.resource;
                  const reserved = runnerReservation(target, resource, operation);
                  if (!original || original.machineId !== reserved.machineId || original.path !== reserved.path) throw Object.assign(new Error("Workspace identity changed after node admission."), { code: "WORKSPACE_CHANGED" });
                }
              } : void 0,
              stageDownload: attachment && operation.kind === "download" ? (identity2, folder) => superviseDownload(getJournal(), request2, operation, attachment.scope, identity2, folder, argv, async () => {
                await request2.assertWritable();
                if (!await approve(downloadApproval(target, workspace, operation), true)) {
                  if (!controller.signal.aborted) stopStage(getJournal(), operationId);
                  throw new Error("Download lease expired.");
                }
              }) : void 0,
              recordDownloadParent: admitted && operation.kind === "download" ? (identity2) => {
                getJournal().downloadParent(operationId, identity2);
                if (attachment?.resume) detachPublishedStage(getJournal(), operationId, getJournal().get(operationId).resource.path);
              } : void 0,
              recordStep: admitted ? async (step) => {
                getJournal().step(operationId, step);
              } : void 0,
              recordProcess: admitted ? (event) => {
                getJournal().process(operationId, event);
              } : void 0,
              onEvent: (event) => send({ type: "event", event })
            };
            const result2 = operation.kind === "receive-upload" ? await publishUpload(
              { ...request2, operation },
              (identity2) => assets.receive(operation, target, workspace, operationId, identity2, controller.signal, send),
              () => {
                publishingAsset = true;
              }
            ) : operation.kind === "receive-asset" ? await publishAsset(
              { ...request2, operation },
              (identity2) => assets.receive(operation, target, workspace, operationId, identity2, controller.signal, send),
              () => {
                publishingAsset = true;
              }
            ) : await executeLocal(request2);
            if (admitted) {
              if (attachment && controller.signal.aborted && !stopped && !result2.ok && (downloadApproved || attachment.resume))
                throw new Error("Download connection lost.");
              if (stopped && attachment) await awaitStageStop(getJournal(), operationId);
              const receipt2 = getJournal().finish(operationId, result2);
              if (receipt2.state === "uncertain" && (result2.ok || result2.evidence.some((e) => e.sandboxStopConfirmed || e.serverStopConfirmed))) throw Object.assign(new Error("A command returned while a recorded process group is still alive. Reconcile the node before continuing."), { code: "REMOTE_UNCERTAIN" });
            }
            const inventory = negotiated && operation.kind === "attest-workspace" && result2.ok && target.infrastructure && typeof frame.inventoryBinding === "string" && frame.inventoryBinding === infrastructureAgreement(target);
            complete(result2, inventory ? missingPrerequisites() : void 0);
          } catch (error2) {
            if (admitted) {
              if (attachment && controller.signal.aborted && !stopped && (downloadApproved || attachment.resume)) throw error2;
              if (operation.kind === "process") {
                const receipt2 = getJournal().get(operationId);
                if (receipt2?.state === "running" && receipt2.processGate && !receipt2.processes.length) {
                  const result2 = {
                    ok: false,
                    evidence: [],
                    output: "Comando non avviato. " + (error2 instanceof Error ? error2.message : "Preparazione interrotta."),
                    data: { notStarted: true, reason: "preparation_failed" }
                  };
                  getJournal().finish(operationId, result2);
                  complete(result2);
                  return;
                }
              }
              if (operation.kind === "download" && !downloadApproved && getJournal().get(operationId)?.state === "running") {
                const result2 = { ok: false, evidence: [], output: "Download non avviato. Verifica la cartella e le autorizzazioni." };
                getJournal().finish(operationId, result2);
                complete(result2);
                return;
              }
              if ((operation.kind === "receive-asset" || operation.kind === "receive-upload") && !publishingAsset) {
                const result2 = { ok: false, evidence: [], output: error2 instanceof Error ? error2.message : "Asset transfer failed." };
                getJournal().finish(operationId, result2);
                complete(result2);
                return;
              }
              if (getJournal().get(operationId)?.state === "running") getJournal().finish(operationId, void 0, error2);
              throw Object.assign(new Error(error2 instanceof Error ? error2.message : "Runner operation interrupted."), { code: "REMOTE_UNCERTAIN", effectDispatched: true });
            }
            throw error2;
          }
        })().catch(fail);
      });
    });
  } finally {
    process.removeListener("SIGTERM", cancel);
    process.removeListener("SIGINT", cancel);
    process.removeListener("SIGHUP", cancel);
    process.stdout.removeListener("error", cancel);
    journal?.close();
  }
}

// src/execution/runner-entry.ts
startRunner().catch((error2) => {
  process.stdout.write(JSON.stringify({ type: "error", error: error2 instanceof Error ? error2.message : "Runner failed.", code: error2?.code, effectDispatched: error2?.effectDispatched }) + "\n", () => process.exit(1));
});
