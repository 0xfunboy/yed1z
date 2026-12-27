// scripts/update-native-runtimes.ts
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { lstat, mkdir, mkdtemp, readFile, readlink, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path2 from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

// src/adapters/antigravity-profile.ts
import { constants, lstatSync, mkdirSync, realpathSync } from "node:fs";
import path from "node:path";
var PROFILE_FLAGS = /^--(?:gemini[-_]dir|app[-_]data[-_]dir|cli_dir_name|cli_log_file|log-file|login|use_stubby_auth|dangerously-skip-permissions)(?:=|$)/;
var DEFAULT_ARGS = ["acp", "--sandbox", "--disable-telemetry"];
function privateRuntimeDirectory(directory) {
  mkdirSync(directory, { recursive: true, mode: 448 });
  const info = lstatSync(directory);
  const canonical = realpathSync(directory);
  if (!info.isDirectory() || info.isSymbolicLink() || canonical !== path.resolve(directory) || process.platform !== "win32" && ((info.mode & 63) !== 0 || process.getuid && info.uid !== process.getuid())) {
    throw new Error("Native account directory must be owned by the service user, private (0700) and not a symlink.");
  }
  return canonical;
}
function managedFlags(directory) {
  return ["--gemini-dir", path.join(directory, "gemini"), "--app-data-dir", "antigravity-cli"];
}
function managedEnvironment(directory) {
  return {
    // Override OS credential lookup paths as well as ACP's own data directory.
    XDG_CONFIG_HOME: privateRuntimeDirectory(path.join(directory, "config")),
    XDG_DATA_HOME: privateRuntimeDirectory(path.join(directory, "data")),
    XDG_CACHE_HOME: privateRuntimeDirectory(path.join(directory, "cache")),
    XDG_STATE_HOME: privateRuntimeDirectory(path.join(directory, "state")),
    XDG_RUNTIME_DIR: privateRuntimeDirectory(path.join(directory, "runtime")),
    DBUS_SESSION_BUS_ADDRESS: "unix:path=" + path.join(directory, "runtime", "no-session-bus")
  };
}
function bindAntigravityProfile(connection, location) {
  const directory = privateRuntimeDirectory(location);
  const args = connection.args ?? DEFAULT_ARGS;
  if (args.some((arg) => PROFILE_FLAGS.test(arg))) {
    throw new Error("Antigravity isolated accounts require an ACP launcher without global profile, login or permission overrides.");
  }
  privateRuntimeDirectory(path.join(directory, "gemini"));
  return {
    ...connection,
    isolatedProfilePath: directory,
    args: [...args, ...managedFlags(directory)],
    env: { ...connection.env, ...managedEnvironment(directory) }
  };
}

// package.json
var package_default = {
  name: "yed1z-command",
  version: "1.0.0-rc.13",
  private: true,
  type: "module",
  description: "Distributed agent control room: one coordinator, many inference and execution nodes",
  license: "SEE LICENSE.md",
  engines: {
    node: ">=24.15.0 <25"
  },
  scripts: {
    start: "node dist/server.mjs",
    setup: "node dist/cli.mjs init",
    build: "node scripts/build.ts",
    typecheck: "tsc --noEmit",
    test: "node --test tests/*.test.ts",
    check: "npm run architecture && npm run typecheck && npm test && npm run build",
    "package:vsix": "node scripts/package-vsix.ts",
    smoke: "node scripts/smoke.ts",
    "verify:reproducible": "node scripts/verify-reproducible.ts",
    "verify:rollback": "node scripts/verify-rollback.ts",
    "verify:release": "node scripts/verify-release.ts",
    "release:hashes": "node scripts/verify-release.ts --hashes",
    architecture: "node scripts/check-architecture.ts"
  },
  devDependencies: {
    "@types/node": "22.20.5",
    "@types/vscode": "1.95.0",
    "@vscode/vsce": "4.1.0",
    esbuild: "^0.28.2",
    jsdom: "31.0.0",
    marked: "18.2.1",
    typescript: "5.9.3",
    yauzl: "3.4.0"
  },
  dependencies: {
    "@earendil-works/pi-schema": "1.9.1",
    parse5: "8.1.1",
    saxes: "6.0.0"
  }
};

// src/version.ts
var VERSION = package_default.version;

// src/adapters/client-info.ts
var NATIVE_CLIENT_INFO = Object.freeze({ name: "yed1z", title: "yed1z Control Room", version: VERSION });

// src/adapters/vendor/backends/rpc.ts
import { spawn } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import { join } from "node:path";

// src/adapters/vendor/environment.ts
var INHERITED = /* @__PURE__ */ new Set([
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TERM",
  "TMPDIR",
  "TEMP",
  "TMP",
  "SystemRoot",
  "SYSTEMROOT",
  "WINDIR",
  "COMSPEC",
  "APPDATA",
  "LOCALAPPDATA",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_CACHE_HOME",
  "XDG_STATE_HOME",
  "AGY_CLI_DISABLE_AUTO_UPDATE"
]);
var FORBIDDEN = /(?:authorization|api[-_]?key|token|secret|password|cookie|credential|^NODE_OPTIONS$|^NODE_PATH$|^LD_|^DYLD_|^PYTHONPATH$|^BASH_ENV$|^ENV$)/i;
function runtimeEnvironment(overrides) {
  const result = {};
  for (const key of INHERITED) if (process.env[key] !== void 0) result[key] = process.env[key];
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || FORBIDDEN.test(key) || value.includes("\0")) {
      throw new Error("Runtime environment contains a forbidden credential or injection field.");
    }
    result[key] = value;
  }
  return result;
}

// src/provider-access.ts
function providerAccessFailure(error) {
  if (!error || typeof error !== "object") return;
  const details = error;
  const code = typeof details.providerCode === "string" ? details.providerCode : typeof details.code === "string" ? details.code : "";
  if (["PROVIDER_ACCESS_POLICY", "PROVIDER_SUSPENDED", "PROVIDER_AUTH_REQUIRED", "FORBIDDEN", "NOT_FOUND"].includes(code)) return;
  const text = `${code} ${typeof details.message === "string" ? details.message.slice(0, 8192) : ""}`;
  if (/\b(?:service[_ -]disabled|account[_ -]suspended)\b|\b(?:account|service)\s+(?:has been\s+|is\s+)?(?:disabled|suspended)\b/i.test(text))
    return { kind: "service-disabled", code: "SERVICE_DISABLED", message: "Il provider ha disabilitato o sospeso l\u2019accesso. Connessione in quarantena; nessuna rotazione automatica. Verifica lo stato con il provider." };
  if (/\b(?:tos[_ -]violation|terms[_ -](?:restricted|violation)|terms[_ -]of[_ -]service[_ -]violation)\b|\b(?:violation|breach|violat(?:es|ing|ion of))\b.{0,80}\bterms of (?:service|use)\b|\bterms of (?:service|use)\b.{0,80}\b(?:violat\w*|breach)\b/i.test(text))
    return { kind: "terms-restricted", code: "TERMS_RESTRICTED", message: "Il provider ha segnalato una restrizione delle condizioni di accesso. Connessione in quarantena; nessun retry o passaggio automatico ad altri account." };
  if (details.status === 401 || details.upstreamStatus === 401 || /\b(?:authentication[_ -]required|invalid[_ -](?:api[_ -]key|credentials|grant)|unauthenticated|unauthorized|login required)\b/i.test(text))
    return { kind: "authentication", code: "AUTHENTICATION_REQUIRED", message: "Il provider ha rifiutato l\u2019autenticazione di questo account. Ripara la credenziale o completa il login ufficiale." };
}

// src/adapters/vendor/backends/rpc.ts
function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function string(value) {
  return typeof value === "string" ? value : "";
}
function cancelled() {
  const error = new Error("Operation cancelled.");
  error.name = "AbortError";
  return error;
}
var RpcMethodError = class extends Error {
  code;
  constructor(message, code = -32601) {
    super(message);
    this.name = "RpcMethodError";
    this.code = code;
  }
};
var RpcRemoteError = class extends Error {
  code;
  category;
  providerCode;
  status;
  constructor(label, method, value) {
    const error = record(value);
    const data = record(error.data);
    const category = string(data.type);
    const knownCategory = category === "modelProviderMismatch" ? category : "";
    const code = typeof error.code === "number" ? error.code : -32603;
    const access = providerAccessFailure({ code: typeof error.code === "string" ? error.code : category, message: string(error.message) });
    super(`${label}: ${method} failed (RPC ${code}${knownCategory ? `, ${knownCategory}` : ""}). Check the official CLI's login and configuration.`);
    this.name = "RpcRemoteError";
    this.code = code;
    this.category = knownCategory;
    this.providerCode = access?.code;
    if (!access && method === "session/prompt" && (code === 429 || data.status === 429 || data.status === "RESOURCE_EXHAUSTED")) this.status = 429;
  }
};
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  void promise.catch(() => void 0);
  return { promise, resolve, reject };
}
var JsonRpcProcess = class _JsonRpcProcess {
  failure;
  child;
  options;
  pending = /* @__PURE__ */ new Map();
  rejectFailure;
  decoder = new StringDecoder("utf8");
  buffer = "";
  stderrTail = Buffer.alloc(0);
  nextId = 1;
  terminalError;
  disposed = false;
  windowsTreeKillStarted = false;
  static MAX_FRAME_BYTES = 8 * 1024 * 1024;
  static MAX_STDERR_BYTES = 8192;
  constructor(options) {
    this.options = options;
    const failed = deferred();
    this.failure = failed.promise;
    this.rejectFailure = failed.reject;
    this.child = spawn(options.command, options.args, {
      cwd: options.cwd,
      env: runtimeEnvironment(options.env),
      shell: false,
      windowsHide: true,
      // A separate Unix process group lets cancellation also stop spawned tools.
      detached: process.platform !== "win32",
      stdio: ["pipe", "pipe", "pipe"]
    });
    this.child.stdout.on("data", (data) => this.receive(data));
    this.child.stderr.on("data", (data) => {
      this.stderrTail = Buffer.from(Buffer.concat([this.stderrTail, data]).subarray(-_JsonRpcProcess.MAX_STDERR_BYTES));
    });
    this.child.stdin.on("error", () => this.fail(new Error(`${options.label}: input stream closed.`)));
    this.child.stdout.on("error", () => this.fail(new Error(`${options.label}: output stream failed.`)));
    this.child.on("error", (error) => {
      const suffix = error.code === "ENOENT" ? "Executable not found. Install the official CLI or configure a native executable path." : "Unable to launch the official CLI.";
      this.fail(new Error(`${options.label}: ${suffix}`));
    });
    this.child.on("close", (code, signal) => {
      if (!this.disposed) this.fail(new Error(`${options.label}: runtime exited before completion (${signal ? `signal ${signal}` : `code ${code ?? "unknown"}`}).`));
      this.stderrTail = Buffer.alloc(0);
    });
  }
  request(method, params = {}, options = {}) {
    if (this.terminalError) return Promise.reject(this.terminalError);
    if (options.signal?.aborted) return Promise.reject(cancelled());
    const id = this.nextId++;
    const promise = new Promise((resolve, reject) => {
      const timeoutMs = options.timeoutMs ?? this.options.requestTimeoutMs;
      const abort = () => {
        const pending = this.pending.get(id);
        if (!pending) return;
        this.pending.delete(id);
        pending.cleanup();
        reject(cancelled());
      };
      const timer = options.timeoutMs === null ? void 0 : setTimeout(() => {
        const pending = this.pending.get(id);
        if (!pending) return;
        this.pending.delete(id);
        pending.cleanup();
        reject(new Error(`${this.options.label}: ${method} timed out.`));
      }, timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", abort);
        options.onSettled?.();
      };
      this.pending.set(id, { method, resolve, reject, cleanup });
      options.signal?.addEventListener("abort", abort, { once: true });
      this.send({ jsonrpc: "2.0", id, method, params });
    });
    return promise;
  }
  notify(method, params = {}) {
    this.send({ jsonrpc: "2.0", method, params });
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.fail(new Error(`${this.options.label}: runtime closed.`));
    this.child.stdin.end();
    this.kill("SIGTERM");
    setTimeout(() => this.kill("SIGKILL"), 800);
    this.stderrTail = Buffer.alloc(0);
  }
  kill(signal) {
    const pid = this.child.pid;
    if (!pid) return;
    try {
      if (process.platform !== "win32") process.kill(-pid, signal);
      else if (!this.windowsTreeKillStarted) {
        this.windowsTreeKillStarted = true;
        const killer = spawn(join(process.env.SystemRoot || "C:\\Windows", "System32", "taskkill.exe"), ["/PID", String(pid), "/T", "/F"], {
          shell: false,
          windowsHide: true,
          stdio: "ignore"
        });
        killer.once("error", () => {
          try {
            this.child.kill();
          } catch {
          }
        });
        killer.unref();
      } else this.child.kill(signal);
    } catch {
    }
  }
  fail(error) {
    if (this.terminalError) return;
    this.terminalError = error;
    this.rejectFailure(error);
    for (const pending of this.pending.values()) {
      pending.cleanup();
      pending.reject(error);
    }
    this.pending.clear();
  }
  send(message) {
    if (this.terminalError || this.disposed) return;
    if (this.options.omitJsonRpcVersion) delete message.jsonrpc;
    const frame = JSON.stringify(message) + "\n";
    if (Buffer.byteLength(frame) > _JsonRpcProcess.MAX_FRAME_BYTES) {
      this.fail(new Error(`${this.options.label}: RPC message exceeded the 8 MiB limit.`));
      return;
    }
    this.child.stdin.write(frame, (error) => {
      if (error) this.fail(new Error(`${this.options.label}: unable to write an RPC message.`));
    });
  }
  receive(data) {
    if (this.terminalError || this.disposed) return;
    this.buffer += this.decoder.write(data);
    let newline;
    while ((newline = this.buffer.indexOf("\n")) !== -1) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (!line) continue;
      if (Buffer.byteLength(line) > _JsonRpcProcess.MAX_FRAME_BYTES) {
        this.fail(new Error(`${this.options.label}: RPC message exceeded the 8 MiB limit.`));
        return;
      }
      try {
        const message = JSON.parse(line);
        if (!message || typeof message !== "object" || Array.isArray(message)) throw new Error("Invalid RPC message");
        this.dispatch(message);
      } catch {
        this.fail(new Error(`${this.options.label}: invalid JSON-RPC output from the official CLI.`));
        return;
      }
    }
    if (Buffer.byteLength(this.buffer) > _JsonRpcProcess.MAX_FRAME_BYTES) {
      this.fail(new Error(`${this.options.label}: RPC frame exceeded the 8 MiB limit.`));
    }
  }
  dispatch(message) {
    if (typeof message.method === "string") {
      const params = record(message.params);
      if (typeof message.id === "string" || typeof message.id === "number") {
        const id = message.id;
        Promise.resolve().then(() => this.options.onRequest(message.method, params)).then(
          (result) => this.send({ jsonrpc: "2.0", id, result: result ?? {} }),
          (error) => this.send({ jsonrpc: "2.0", id, error: {
            code: error instanceof RpcMethodError ? error.code : -32603,
            message: error instanceof RpcMethodError ? error.message : "Client could not handle this request."
          } })
        );
      } else {
        this.options.onNotification(message.method, params);
      }
      return;
    }
    if (typeof message.id !== "number" && typeof message.id !== "string") throw new Error("Missing RPC id");
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    pending.cleanup();
    if ("error" in message) pending.reject(new RpcRemoteError(this.options.label, pending.method, message.error));
    else if ("result" in message) pending.resolve(message.result);
    else pending.reject(new Error(`${this.options.label}: RPC response contained neither a result nor an error.`));
  }
};

// src/adapters/vendor/backends/codex-profile.ts
var chatgptUrl = "https://chatgpt.com/backend-api/";
var textFeatures = [
  "apps",
  "plugins",
  "hooks",
  "shell_tool",
  "shell_snapshot",
  "unified_exec",
  "multi_agent",
  "multi_agent_v2",
  "memories",
  "goals",
  "skill_search",
  "skill_mcp_dependency_install"
];
function codexArgs(profile, login = false, workspaceBound = false, includedUsage = false, webSearch = false) {
  const args = [...profile.args ?? ["app-server", "--listen", "stdio://"]];
  if (profile.env?.CODEX_HOME) args.push("-c", 'cli_auth_credentials_store="file"');
  if (login || includedUsage) args.push("-c", 'forced_login_method="chatgpt"');
  if (includedUsage) args.push(
    "-c",
    'model_provider="openai"',
    "-c",
    `chatgpt_base_url="${chatgptUrl}"`,
    "-c",
    webSearch ? 'web_search="live"' : 'web_search="disabled"',
    ...textFeatures.flatMap((feature) => ["-c", `features.${feature}=false`])
  );
  if (workspaceBound) args.push("-c", "features.apps=false", "-c", "features.plugins=false");
  return args;
}
async function confirmCodexProfile(rpc, initialized, directory, signal, login = false, workspace, includedUsage = false, webSearch = false) {
  if (!directory || record(initialized).codexHome !== directory) {
    throw new Error("Codex did not confirm the isolated account directory. Check the official CLI configuration.");
  }
  const effective = record(record(await rpc.request("config/read", { includeLayers: false, cwd: workspace }, { signal })).config);
  if (effective.cli_auth_credentials_store !== "file" || (login || includedUsage) && effective.forced_login_method !== "chatgpt") {
    throw new Error("Codex did not confirm the isolated file credential store for this account.");
  }
  if (includedUsage) {
    const features = record(effective.features);
    if (effective.model_provider !== "openai" || effective.chatgpt_base_url !== chatgptUrl || effective.openai_base_url != null || !webSearch && effective.web_search !== "disabled" || Object.hasOwn(record(effective.model_providers), "openai") || textFeatures.some((feature) => features[feature] !== false) || Object.values(record(effective.mcp_servers)).some((server) => record(server).enabled !== false)) {
      throw Object.assign(new Error("Codex non ha confermato il profilo ChatGPT testuale isolato sul coordinator."), { code: "NATIVE_WORKSPACE_SETUP" });
    }
    if (webSearch && effective.web_search !== "live")
      throw Object.assign(new Error("Il profilo Codex non ha confermato la ricerca web live."), { code: "WEB_SEARCH_UNSUPPORTED" });
  }
  if (workspace) {
    const features = record(effective.features);
    const activeMcp = Object.values(record(effective.mcp_servers)).some((server) => record(server).enabled !== false);
    if (features.apps !== false || features.plugins !== false || activeMcp) {
      throw Object.assign(new Error("Codex did not confirm restricted workspace tools. Disable configured external MCP servers in the managed workspace profile."), { code: "NATIVE_WORKSPACE_SETUP" });
    }
  }
}

// scripts/update-native-runtimes.ts
var exec = promisify(execFile);
var tools = ["codex", "agy"];
var root = path2.resolve(process.env.YED1Z_CLI_ROOT ?? path2.join(homedir(), ".local/share/yed1z-runtime-tools/managed"));
var dashboard = new URL(process.env.YED1Z_CLI_IDLE_URL ?? "http://127.0.0.1:8081/api/dashboard");
if (dashboard.protocol !== "http:" || dashboard.hostname !== "127.0.0.1" || dashboard.pathname !== "/api/dashboard" || dashboard.username || dashboard.password || dashboard.search || dashboard.hash) throw new Error("Expected the local coordinator dashboard.");
var environment = { ...runtimeEnvironment(), AGY_CLI_DISABLE_AUTO_UPDATE: "true" };
var stable = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;
var report = (tool, event, version) => console.log(JSON.stringify({ at: (/* @__PURE__ */ new Date()).toISOString(), tool, event, ...version && { version } }));
async function fileExists(file) {
  try {
    await lstat(file);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}
async function linkAtomically(destination, target, scratch) {
  const temp = path2.join(scratch, path2.basename(destination) + ".link");
  await symlink(target, temp);
  await rename(temp, destination);
}
async function commandVersion(binary) {
  const { stdout } = await exec(binary, ["--version"], { env: environment, timeout: 8e3, maxBuffer: 8192 });
  const value = stdout.trim().match(/^(?:codex-cli |agy )?(\d{1,6}\.\d{1,6}\.\d{1,6})$/)?.[1];
  if (!value) throw new Error("The launcher did not report a stable version.");
  return value;
}
function isNewer(candidate, current) {
  const a = candidate.split(".").map(Number), b = current.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}
async function get(url, timeout = 15e3) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout), redirect: "error" });
  if (!response.ok) throw new Error("Request failed with HTTP " + response.status);
  return response;
}
async function coordinatorIdle() {
  const activity = record(record(record(await (await get(dashboard, 5e3)).json()).stats).activity);
  if (record(activity.api).inFlight !== 0 || record(activity.harness).activeRuns !== 0) return false;
  const { stdout } = await exec("systemctl", ["--user", "show", "yed1z-control-room.service", "--property=ControlGroup", "--value"], { timeout: 3e3 });
  const group = stdout.trim();
  if (!group.startsWith("/") || path2.normalize(group) !== group || !group.endsWith("/yed1z-control-room.service")) return false;
  for (const pid of (await readFile(path2.join("/sys/fs/cgroup", group, "cgroup.procs"), "utf8")).split("\n")) {
    if (!/^\d+$/.test(pid)) continue;
    const exe = await readlink("/proc/" + pid + "/exe").catch(() => "");
    if (tools.includes(path2.basename(exe.replace(/ \(deleted\)$/, "")))) return false;
  }
  return true;
}
async function validate(tool, binary, version, scratch) {
  if (await commandVersion(binary) !== version) throw new Error("Candidate version mismatch.");
  const directory = privateRuntimeDirectory(path2.join(scratch, "probe"));
  const signal = AbortSignal.timeout(18e3);
  const codex = tool === "codex";
  const profile = { id: "codex", name: "Runtime probe", kind: "codex", model: "", accountId: "probe", command: binary, env: { CODEX_HOME: directory } };
  const antigravity = codex ? void 0 : bindAntigravityProfile({ id: "agy", kind: "antigravity", label: "Runtime probe", command: binary, env: { AGY_CLI_DISABLE_AUTO_UPDATE: "true" } }, directory);
  const rpc = new JsonRpcProcess({
    label: tool + " update compatibility probe",
    command: binary,
    args: codex ? codexArgs(profile) : antigravity.args,
    cwd: directory,
    env: codex ? profile.env : antigravity.env,
    omitJsonRpcVersion: codex,
    requestTimeoutMs: 12e3,
    onNotification: () => {
    },
    onRequest: async () => {
      throw new RpcMethodError("Runtime probe does not authorize actions.");
    }
  });
  try {
    const initialized = await rpc.request("initialize", codex ? { clientInfo: NATIVE_CLIENT_INFO, capabilities: { experimentalApi: false, requestAttestation: false } } : { protocolVersion: 1, clientInfo: NATIVE_CLIENT_INFO, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, auth: { terminal: true } } }, { signal });
    if (codex) {
      rpc.notify("initialized");
      await confirmCodexProfile(rpc, initialized, directory, signal);
      const models = record(await rpc.request("model/list", { limit: 1, includeHidden: false }, { signal }));
      if (!Array.isArray(models.data)) throw new Error("Codex did not negotiate model/list.");
    } else if (record(initialized).protocolVersion !== 1) {
      throw new Error("Antigravity did not negotiate ACP v1.");
    }
  } finally {
    rpc.dispose();
  }
}
async function prepareCodex(directory, version, integrity) {
  try {
    await exec("npm", [
      "install",
      "--prefix",
      directory,
      "--cache",
      path2.join(directory, "cache"),
      "--userconfig",
      "/dev/null",
      "--globalconfig",
      path2.join(directory, "global.npmrc"),
      "--registry",
      "https://registry.npmjs.org/",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--save-exact",
      "@openai/codex@" + version
    ], { cwd: directory, env: environment, timeout: 15e4, maxBuffer: 65536 });
  } catch {
    throw new Error("npm could not stage the official Codex release.");
  }
  const lock = record(JSON.parse(await readFile(path2.join(directory, "package-lock.json"), "utf8")));
  if (record(record(lock.packages)["node_modules/@openai/codex"]).integrity !== integrity) throw new Error("Codex npm integrity mismatch.");
  const arch = process.arch === "x64" ? "x86_64" : "aarch64";
  const installed = path2.join(directory, "node_modules/@openai/codex-linux-" + process.arch, "vendor", arch + "-unknown-linux-musl");
  await rename(installed, path2.join(directory, "runtime"));
  return "bin/codex";
}
async function prepareAntigravity(directory, url, checksum) {
  const archive = path2.join(directory, "release.tar.gz"), runtime = path2.join(directory, "runtime");
  const response = await get(url, 15e4);
  if (!response.body) throw new Error("Missing Antigravity archive.");
  let bytes = 0;
  const hash = createHash("sha512");
  const limit = new Transform({ transform(chunk, _encoding, callback) {
    bytes += chunk.length;
    if (bytes > 512 * 1024 * 1024) return callback(new Error("Antigravity download exceeds size limit."));
    hash.update(chunk);
    callback(null, chunk);
  } });
  const body = response.body;
  await pipeline(Readable.fromWeb(body), limit, createWriteStream(archive, { mode: 384 }));
  if (hash.digest("hex") !== checksum) throw new Error("Antigravity archive checksum mismatch.");
  await mkdir(runtime, { mode: 448 });
  const extracted = await exec("tar", ["-xOzf", archive, "--", "antigravity"], { encoding: "buffer", timeout: 45e3, maxBuffer: 512 * 1024 * 1024 });
  await writeFile(path2.join(runtime, "agy"), extracted.stdout, { mode: 320, flag: "wx" });
  return "agy";
}
async function stage(tool, current, directory) {
  if (tool === "codex") {
    const release2 = record(await (await get("https://registry.npmjs.org/@openai%2fcodex/latest")).json());
    const version2 = String(release2.version ?? ""), integrity = String(record(release2.dist).integrity ?? "");
    if (release2.name !== "@openai/codex" || !stable.test(version2) || !/^sha512-[A-Za-z0-9+/=]+$/.test(integrity)) throw new Error("Invalid Codex stable release metadata.");
    if (!isNewer(version2, current)) return;
    return { version: version2, binary: await prepareCodex(directory, version2, integrity) };
  }
  const arch = process.arch === "x64" ? "amd64" : "arm64";
  const musl = await fileExists(path2.join("/lib", "libc.musl-" + (arch === "amd64" ? "x86_64" : "aarch64") + ".so.1"));
  const manifest = "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/linux_" + arch + (musl ? "_musl" : "") + ".json";
  const release = record(await (await get(manifest)).json());
  const version = String(release.version ?? ""), sha512 = String(release.sha512 ?? "");
  const url = new URL(String(release.url ?? ""));
  if (!stable.test(version) || !/^[a-f0-9]{128}$/.test(sha512) || url.origin !== "https://storage.googleapis.com" || url.username || url.password || !url.pathname.startsWith("/antigravity-public/antigravity-cli/" + version + "-") || !url.pathname.endsWith(".tar.gz")) throw new Error("Invalid Antigravity stable release metadata.");
  if (!isNewer(version, current)) return;
  return { version, binary: await prepareAntigravity(directory, url, sha512) };
}
async function update(tool, scratch) {
  const active = path2.join(root, "bin", tool), previous = path2.join(root, "previous", tool);
  const original = await realpath(active);
  const version = await commandVersion(original);
  if (await fileExists(path2.join(root, tool + ".paused"))) {
    report(tool, "paused", version);
    return;
  }
  const candidate = await stage(tool, version, scratch);
  if (!candidate) {
    report(tool, "current", version);
    return;
  }
  await validate(tool, path2.join(scratch, "runtime", candidate.binary), candidate.version, scratch);
  if (!await coordinatorIdle()) {
    report(tool, "deferred-busy", version);
    return;
  }
  const release = path2.join(root, "releases", tool + "-" + candidate.version + "-" + path2.basename(scratch));
  await rename(path2.join(scratch, "runtime"), release);
  try {
    await linkAtomically(previous, original, scratch);
    await linkAtomically(active, path2.join(release, candidate.binary), scratch);
  } catch (error) {
    await rm(release, { recursive: true, force: true });
    throw error;
  }
  report(tool, "updated", candidate.version);
}
if (process.platform !== "linux" || !["x64", "arm64"].includes(process.arch)) throw new Error("Managed CLI updates require 64-bit Linux.");
privateRuntimeDirectory(root);
for (const name of ["bin", "previous", "releases"]) privateRuntimeDirectory(path2.join(root, name));
var [operation = "update", selected] = process.argv.slice(2);
if (!["update", "status", "rollback", "resume"].includes(operation) || selected && !tools.includes(selected) || ["rollback", "resume"].includes(operation) && !selected || process.argv.length > 4) throw new Error("Use update|status [codex|agy], or rollback|resume codex|agy.");
for (const tool of selected ? [selected] : tools) {
  const scratch = await mkdtemp(path2.join(root, ".stage-"));
  try {
    const active = path2.join(root, "bin", tool), paused = path2.join(root, tool + ".paused");
    if (operation === "status") report(tool, await fileExists(paused) ? "paused" : "active", await commandVersion(await realpath(active)));
    else if (operation === "resume") {
      await rm(paused, { force: true });
      report(tool, "resumed");
    } else if (operation === "rollback") {
      const prior = await realpath(path2.join(root, "previous", tool));
      const version = await commandVersion(prior);
      if (!await coordinatorIdle()) throw new Error("Coordinator busy. Retry when current work finishes.");
      await writeFile(paused, "paused\n", { mode: 384 });
      await linkAtomically(active, prior, scratch);
      report(tool, "rolled-back", version);
    } else await update(tool, scratch);
  } catch (error) {
    const message = error.code ? "Launcher or filesystem operation failed." : error.message;
    console.error(JSON.stringify({ tool, event: "failed", message }));
    process.exitCode = 1;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
