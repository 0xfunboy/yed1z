"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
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

// vscode/src/extension.ts
var extension_exports = {};
__export(extension_exports, {
  CommandView: () => CommandView,
  activate: () => activate,
  deactivate: () => deactivate
});
module.exports = __toCommonJS(extension_exports);

// web/transport-limits.ts
function isConversationTransfer(method, path4) {
  if (typeof path4 !== "string") return false;
  return (method === "PUT" || method === "GET") && /^\/api\/projects\/[a-zA-Z0-9_-]+\/drafts\/[a-zA-Z0-9_-]+$/.test(path4) || method === "POST" && /^\/api\/conversations\/[a-zA-Z0-9_-]+\/(?:messages|rewrite)$/.test(path4);
}
function gatewayTimeoutMs(method, path4) {
  return isConversationTransfer(method, path4) ? 3e5 : 12e4;
}

// vscode/src/extension.ts
var vscode4 = __toESM(require("vscode"), 1);
var import_node_crypto2 = require("node:crypto");
var import_node_os3 = require("node:os");
var import_node_path3 = __toESM(require("node:path"), 1);

// web/download.ts
function isDeliveryDownload(path4) {
  return /^\/api\/artifacts\/[a-zA-Z0-9_-]+\/download$/.test(path4) || /^\/api\/conversations\/[a-zA-Z0-9_-]+\/deliveries\/download\?revision=[a-f0-9]{64}$/.test(path4);
}
function downloadFilename(input) {
  const basename = input.replaceAll("\\", "/").split("/").pop() ?? "";
  const name = basename.replace(/[\x00-\x1f\x7f<>:"|?*]/g, "_").trim().replace(/[. ]+$/g, "") || "download";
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
  const configuredServer = /^\/api\/workbench\/servers\/configured(?:%3[aA]|:)[a-zA-Z0-9_-]+(?:\/(?:tree|file|verify|repositories|folders))?$/.test(pathname);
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
      const value = params.get(field);
      return field === "path" && value.length <= 4096 && !/[\\\x00-\x1f\x7f]/.test(value) && !value.split("/").includes("..") || field === "cursor" && /^[a-zA-Z0-9_-]{1,4096}$/.test(value);
    });
    const sourceHash = sourcePath && uniqueKeys && /^[a-f0-9]{64}$/i.test(params.get("hash") ?? "") && fields.every((field) => field === "hash" || field === "historical" && params.get(field) === "true" || field === "revision" && /^\d{1,10}$/.test(params.get(field)));
    const chatIndex = url.pathname === "/api/bootstrap" && uniqueKeys && params.get("threads") === "index" && fields.every((k) => k === "threads" || k === "limit" && /^\d{1,3}$/.test(params.get(k)) && Number(params.get(k)) >= 1 && Number(params.get(k)) <= 250 || k === "selected" && /^[a-zA-Z0-9_-]{1,200}$/.test(params.get(k)));
    const messagePage = /^\/api\/conversations\/[a-zA-Z0-9_-]+\/window$/.test(url.pathname) && /^\?before=\d{1,10}$/.test(url.search);
    const conversationPage = url.pathname === "/api/conversations" && uniqueKeys && fields.every((field) => {
      const value = params.get(field);
      if (field === "q") return value.length <= 500 && !/[\x00-\x1f\x7f]/.test(value);
      if (field === "projectId") return /^[a-zA-Z0-9_-]{1,200}$/.test(value);
      if (field === "scope") return value === "mine" || value === "team";
      if (field === "cursor") return /^[a-zA-Z0-9_-]{1,2048}$/.test(value);
      return field === "limit" && /^\d{1,3}$/.test(value) && Number(value) > 0 && Number(value) <= 100;
    });
    const teamPage = /^\/api\/runs\/[a-zA-Z0-9_-]+\/tasks(?:\/[a-zA-Z0-9_-]+\/messages)?$/.test(url.pathname) && uniqueKeys && fields.every((field) => field === "cursor" && /^\d{1,8}$/.test(params.get(field)) || field === "limit" && /^\d{1,3}$/.test(params.get(field)) && Number(params.get(field)) > 0 && Number(params.get(field)) <= 100);
    const history = (url.pathname === "/api/runs" || url.pathname === "/api/evidence") && uniqueKeys && fields.every((field) => {
      const value = params.get(field);
      if (field === "cursor") return /^[a-zA-Z0-9_-]+$/.test(value);
      if (field === "limit") return /^\d{1,4}$/.test(value) && Number(value) > 0 && Number(value) <= (url.pathname === "/api/runs" ? 200 : 1e3);
      return (field === "projectId" || field === (url.pathname === "/api/runs" ? "conversationId" : "runId")) && /^[a-zA-Z0-9_-]+$/.test(value);
    });
    const journey = /^\/api\/projects\/[a-zA-Z0-9_-]+\/journey(?:\/[a-zA-Z0-9_-]+(?:\/notes)?)?$/.test(url.pathname) && uniqueKeys && fields.every((field) => {
      const value = params.get(field);
      return field === "limit" && /^\d{1,3}$/.test(value) && Number(value) > 0 && Number(value) <= 100 || field === "cursor" && /^[a-zA-Z0-9_-]{1,1600}$/.test(value);
    });
    const candidatePage = /^\/api\/projects\/[a-zA-Z0-9_-]+\/candidates$/.test(url.pathname) && fields.length === 1 && fields[0] === "before" && /^[1-9]\d{0,14}$/.test(params.get("before") ?? "");
    if (!filesQuery && !chatIndex && !messagePage && !conversationPage && !teamPage && !eventCursor && !sourceHash && !history && !journey && !candidatePage && !isDeliveryDownload(raw)) throw new Error("Parametri API non consentiti.");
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
  let buffer = "", data = [], size = 0;
  const dispatch = () => {
    if (data.length) {
      const parsed = JSON.parse(data.join("\n"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Evento non valido.");
      onEvent(parsed);
    }
    data = [];
    size = 0;
  };
  const line = (value) => {
    if (!value) dispatch();
    else if (value.startsWith("data:")) {
      const text = value.slice(5).replace(/^ /, "");
      size += text.length;
      if (size > 2e6) throw new Error("Evento troppo grande.");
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
var GatewayClient = class {
  endpoint;
  token;
  constructor(endpoint, token) {
    this.endpoint = gatewayUrl(endpoint);
    this.token = token;
  }
  async request(method, path4, body, signal) {
    const target = apiPath(path4);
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
    const limit = isConversationTransfer(method, target) ? 7 * 1024 * 1024 : 3e6;
    if (text && Buffer.byteLength(text) > limit) throw new Error("Richiesta troppo grande.");
    return await fetch(this.endpoint + target, { method, signal, redirect: "error", headers: { Authorization: "Bearer " + this.token, "Content-Type": "application/json", "X-Client-App": "yed1z-vscode" }, ...text === void 0 ? {} : { body: text } });
  }
};

// vscode/src/workbench-host.ts
var vscode = __toESM(require("vscode"), 1);
var import_promises = require("node:fs/promises");
var import_node_crypto = require("node:crypto");
var import_node_os = require("node:os");
var import_node_path = __toESM(require("node:path"), 1);

// src/util.ts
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

// src/workbench-server-import.ts
var identifier = /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,249}$/u;
var host = /^[a-zA-Z0-9_][a-zA-Z0-9_.:-]{0,249}$/u;
function previewSshImport(text) {
  assert(typeof text === "string" && Buffer.byteLength(text) <= 128e3 && !text.includes("\0"), 400, "SSH_IMPORT", "Configurazione SSH testuale fino a 128 KB richiesta.");
  assert(!text.includes("PRIVATE KEY-----"), 400, "SSH_IMPORT_KEY", "Importa soltanto il file config SSH, senza chiavi private.");
  const result = { aliases: [], diagnostics: [] };
  const blocks = [];
  let current = { patterns: ["*"], values: /* @__PURE__ */ new Map(), diagnostics: [] };
  blocks.push(current);
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^(\S+?)(?:\s*=\s*|\s+)(.*?)\s*$/u.exec(line);
    if (!match) {
      result.diagnostics.push("Una riga non \xE8 interpretabile; verifica il file originale.");
      continue;
    }
    const keyword = match[1].toLowerCase(), value = match[2].replace(/\s+#.*$/u, "").trim();
    if (keyword === "host") {
      const patterns = value.split(/\s+/u);
      current = { patterns, values: /* @__PURE__ */ new Map(), diagnostics: [] };
      blocks.push(current);
    } else if (keyword === "match") {
      result.diagnostics.push("Match non importato: le condizioni devono essere configurate dall\u2019operatore sul coordinator.");
      current = { patterns: [], values: /* @__PURE__ */ new Map(), diagnostics: [] };
      blocks.push(current);
    } else if (keyword === "include") {
      result.diagnostics.push("Include non espanso: importa separatamente il file incluso.");
    } else if (keyword === "proxycommand" || keyword === "localcommand" || keyword === "remotecommand") {
      current.diagnostics.push(keyword + " non importato n\xE9 eseguito; richiede configurazione fidata sul coordinator.");
    } else if (["hostname", "user", "port", "identityfile", "proxyjump"].includes(keyword)) {
      if (!current.values.has(keyword)) current.values.set(keyword, value.replace(/^"(.*)"$/u, "$1"));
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
      for (const [key, value] of block.values) if (!values.has(key)) values.set(key, value);
      diagnostics.push(...block.diagnostics);
    }
    const hostname3 = values.get("hostname") || alias, username = values.get("user"), rawPort = values.get("port"), proxyJump = values.get("proxyjump");
    const valid = host.test(hostname3) && (!username || identifier.test(username)) && (!rawPort || /^\d{1,5}$/u.test(rawPort) && Number(rawPort) > 0 && Number(rawPort) <= 65535);
    if (!valid) diagnostics.push("Host, utente o porta richiedono verifica manuale; nessuna espansione di variabili \xE8 eseguita.");
    if (proxyJump) diagnostics.push("ProxyJump richiede un alias gi\xE0 configurato e verificato sul coordinator.");
    const item = {
      alias,
      hostname: host.test(hostname3) ? hostname3 : void 0,
      username: username && identifier.test(username) ? username : void 0,
      port: rawPort && /^\d{1,5}$/u.test(rawPort) ? Number(rawPort) : void 0,
      identityConfigured: values.has("identityfile"),
      supported: valid && diagnostics.length === 0,
      diagnostics
    };
    if (proxyJump && /^[a-zA-Z0-9_.@,:-]{1,250}$/u.test(proxyJump)) item.proxyJump = proxyJump;
    result.aliases.push(item);
  }
  result.diagnostics = [...new Set(result.diagnostics)];
  return result;
}

// src/shared/folder-name.ts
function validFolderName(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 120 && value === value.trim() && !/[<>:"/\\|?*\p{Cc}]/u.test(value) && !value.endsWith(".") && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(value);
}

// vscode/src/workbench-host.ts
async function editorFolder(interactive = true) {
  if (!vscode.workspace.isTrusted) throw new Error("Rendi attendibile il workspace prima di associarlo al progetto.");
  const folders = (vscode.workspace.workspaceFolders ?? []).filter((folder) => ["file", "vscode-remote"].includes(folder.uri.scheme));
  if (!folders.length) throw new Error("Apri una cartella sul server in VS Code prima di associarla al progetto.");
  const uri = vscode.window.activeTextEditor?.document.uri;
  const active = uri && vscode.workspace.getWorkspaceFolder(uri);
  const chosen = folders.length === 1 ? folders[0] : active && folders.includes(active) ? active : !interactive ? folders[0] : (await vscode.window.showQuickPick(folders.map((folder) => ({
    label: folder.name,
    description: folder.uri.fsPath,
    folder
  })), { title: "YED1Z \xB7 Cartella dell\u2019editor da verificare sul server" }))?.folder;
  if (!chosen) return;
  const canonical = await (0, import_promises.realpath)(chosen.uri.fsPath);
  if (!(await (0, import_promises.stat)(canonical)).isDirectory()) throw new Error("La cartella dell\u2019editor non \xE8 disponibile.");
  return { path: canonical, machineIdentity: await editorMachineIdentity() };
}
async function editorMachineIdentity() {
  let identity;
  try {
    identity = (await (0, import_promises.readFile)("/etc/machine-id", "utf8")).trim();
  } catch {
    throw new Error("Questo host non espone un\u2019identit\xE0 macchina verificabile. Usa Remote SSH sul server del progetto oppure il selettore cartelle del gateway.");
  }
  if (!/^[a-f0-9]{32}$/i.test(identity)) throw new Error("Identit\xE0 macchina non valida: associazione automatica non disponibile.");
  return "machine-sha256:" + (0, import_node_crypto.createHash)("sha256").update("yed1z-machine-v1\0" + identity.toLowerCase()).digest("hex");
}
async function openFolder(uri) {
  const folders = vscode.workspace.workspaceFolders;
  const current = folders?.length === 1 ? folders[0]?.uri : void 0;
  if (current?.scheme === uri.scheme && current.authority === uri.authority && current.path.replace(/\/+$/u, "") === uri.path.replace(/\/+$/u, "")) return "unchanged";
  const opened = await vscode.commands.executeCommand("vscode.openFolder", uri, { forceReuseWindow: true });
  return opened === false ? "cancelled" : "requested";
}
async function openVerifiedProjectFolder(directory) {
  const canonical = await (0, import_promises.realpath)(directory);
  if (canonical !== directory || !(await (0, import_promises.stat)(canonical)).isDirectory()) throw new Error("La cartella del progetto \xE8 cambiata. Riapri la destinazione dalla chat.");
  const remote = vscode.workspace.workspaceFolders?.find((folder) => folder.uri.scheme === "vscode-remote")?.uri;
  return openFolder(remote ? remote.with({ path: canonical, query: "", fragment: "" }) : vscode.Uri.file(canonical));
}
async function chooseEditorFolder() {
  const folders = await vscode.window.showOpenDialog({
    title: "YED1Z \xB7 Scegli la cartella del progetto",
    openLabel: "Apri cartella",
    canSelectMany: false,
    canSelectFiles: false,
    canSelectFolders: true,
    defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri
  });
  const chosen = folders?.[0];
  if (!chosen) return "cancelled";
  if (!["file", "vscode-remote"].includes(chosen.scheme)) throw new Error("Scegli una cartella del filesystem locale o remoto di VS Code.");
  return openFolder(chosen);
}
function supportsLocalProjectFolders() {
  return !vscode.env.remoteName && !!vscode.UIKind && vscode.env.uiKind === vscode.UIKind.Desktop;
}
async function chooseLocalProjectFolder(create) {
  const [picked] = await vscode.window.showOpenDialog({
    title: create ? "YED1Z \xB7 Dove creare la cartella?" : "YED1Z \xB7 Cartella del progetto sul PC",
    openLabel: create ? "Scegli cartella superiore" : "Usa questa cartella",
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    defaultUri: vscode.workspace.workspaceFolders?.find((folder) => folder.uri.scheme === "file")?.uri ?? vscode.Uri.file((0, import_node_os.homedir)())
  }) ?? [];
  if (!picked) return;
  if (picked.scheme !== "file") throw new Error("Scegli una cartella di questo computer.");
  const parent = await (0, import_promises.realpath)(picked.fsPath);
  const before = await (0, import_promises.stat)(parent);
  if (!before.isDirectory()) throw new Error("Scegli una cartella di questo computer.");
  if (!create) return parent;
  const name = await vscode.window.showInputBox({
    title: "YED1Z \xB7 Nuova cartella",
    prompt: parent,
    ignoreFocusOut: true,
    validateInput: (value) => validFolderName(value) ? void 0 : "Inserisci un nome, senza percorso."
  });
  if (name === void 0) return;
  if (!validFolderName(name)) throw new Error("Nome cartella non valido.");
  const current = await (0, import_promises.stat)(parent);
  if (await (0, import_promises.realpath)(parent) !== parent || before.dev !== current.dev || before.ino !== current.ino)
    throw new Error("La cartella superiore \xE8 cambiata. Sceglila di nuovo.");
  const directory = import_node_path.default.join(parent, name);
  await (0, import_promises.mkdir)(directory, { mode: 448 });
  return await (0, import_promises.realpath)(directory);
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
async function openIdeSurface(value) {
  if (typeof value !== "string" || !Object.hasOwn(surfaces, value)) {
    throw new IdeHandoffError("invalid_editor_surface", "Vista dell\u2019editor non consentita.");
  }
  const surface = value;
  if (!(await ideSurfaces()).find((item) => item.surface === surface)?.available) {
    throw new IdeHandoffError("editor_surface_unavailable", surface === "remoteExplorer" ? "Remote Explorer non \xE8 disponibile in questa finestra. Verifica l\u2019installazione e l\u2019attivazione dell\u2019estensione Remote Development in VS Code." : "Questa vista non \xE8 disponibile nella finestra corrente di VS Code.");
  }
  try {
    await vscode2.commands.executeCommand(surfaces[surface]);
  } catch {
    throw new IdeHandoffError("editor_surface_unavailable", "La vista non \xE8 pi\xF9 disponibile nella finestra corrente di VS Code.");
  }
}
function controlRoomUrl(endpoint, value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new IdeHandoffError("invalid_portal_link", "Destinazione Control Room non valida.");
  const context = value;
  if (Object.keys(context).some((key) => key !== "view" && key !== "projectId") || !["workspace", "servers", "control"].includes(String(context.view)) || typeof context.view !== "string" || context.projectId !== void 0 && (typeof context.projectId !== "string" || !/^[a-zA-Z0-9_-]{1,200}$/.test(context.projectId))) {
    throw new IdeHandoffError("invalid_portal_link", "Destinazione Control Room non valida.");
  }
  const link = context;
  const fragment = new URLSearchParams({ view: link.view, ...link.projectId ? { project: link.projectId } : {} });
  return `${gatewayUrl(endpoint)}/control#${fragment}`;
}
async function openControlRoom(endpoint, context) {
  const url = controlRoomUrl(endpoint, context);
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
  { id: "opus", label: "Claude Opus" },
  { id: "sonnet", label: "Claude Sonnet" },
  { id: "haiku", label: "Claude Haiku" }
];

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
  const env4 = { ...process.env };
  for (const key of Object.keys(env4)) if (overrides.includes(key.toUpperCase())) delete env4[key];
  return env4;
}
async function claudeLoginStatus(executable, cwd, env4) {
  const result = await exec(
    executable,
    ["auth", "status", "--json"],
    { cwd, env: { ...env4, NO_COLOR: "1" }, timeout: 8e3, maxBuffer: 64 * 1024 }
  ).catch((error) => ({ stdout: error?.stdout ?? "", failed: true }));
  try {
    const status = JSON.parse(result.stdout);
    if (status.loggedIn === false) return "sign-in-required";
    if (status.loggedIn === true && (status.authMethod !== "claude.ai" || status.apiProvider !== "firstParty")) return "sign-in-required";
    if (status.loggedIn === true && !("failed" in result)) return "signed-in";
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
  const model = claude ? claudeSubscriptionModels.find((item) => item.id === modelId)?.id : typeof modelId === "string" && /^[a-z0-9][a-z0-9._-]{0,119}$/u.test(modelId) ? modelId : void 0;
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
  const env4 = personalEnvironment(overrides);
  let subscription = false;
  if (claude) subscription = await claudeLoginStatus(executable, cwd, env4) === "signed-in";
  else try {
    const { stdout, stderr } = await exec(
      executable,
      [...args, "login", "status"],
      { cwd, env: { ...env4, NO_COLOR: "1" }, timeout: 8e3, maxBuffer: 64 * 1024 }
    );
    subscription = [stdout.trim(), stderr.trim()].includes("Logged in using ChatGPT");
  } catch {
  }
  if (!subscription) throw new Error(`Accedi con il tuo abbonamento su questa macchina usando ${claude ? "claude auth login" : "codex login"}, poi riprova.`);
  const launch = remoteControl ? "Avvia Controllo remoto" : `Apri ${name}`;
  const billing = claude ? "Uso incluso: mantieni disattivato l\u2019utilizzo extra nel tuo account Claude." : "Quote, crediti e ricarica seguono le impostazioni del profilo ChatGPT attivo in questo terminale.";
  const remoteDetail = remoteControl ? "Claude Code resta in esecuzione qui. Per continuare nel browser, apri il collegamento claude.ai mostrato nel terminale." : void 0;
  if (await vscode3.window.showInformationMessage(remoteControl ? "Avviare Claude Code con Controllo remoto?" : `Aprire ${name} con la tua sessione personale?`, {
    modal: true,
    detail: [[model, (0, import_node_os2.hostname)(), cwd].filter(Boolean).join(" \xB7 "), remoteDetail, billing].filter(Boolean).join("\n\n")
  }, launch) !== launch) return false;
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

// vscode/src/extension.ts
var keyName = (endpoint) => "yed1z.gateway." + (0, import_node_crypto2.createHash)("sha256").update(endpoint).digest("hex");
var GatewayNotConfigured = class extends Error {
};
var CommandView = class {
  view;
  requests = /* @__PURE__ */ new Map();
  stream;
  configurePromise;
  context;
  hostSubscription;
  constructor(context) {
    this.context = context;
    this.hostSubscription = vscode4.workspace.onDidChangeWorkspaceFolders(() => {
      void this.postHost();
    });
    const activeEditor = vscode4.window.onDidChangeActiveTextEditor?.(() => {
      void this.postHost();
    });
    if (activeEditor) context.subscriptions.push(activeEditor);
    const trust = vscode4.workspace.onDidGrantWorkspaceTrust?.(() => {
      void this.postHost();
    });
    if (trust) context.subscriptions.push(trust);
  }
  endpoint() {
    return this.context.globalState.get("yed1z.endpoint", "http://127.0.0.1:8081");
  }
  post(message) {
    return this.view?.webview.postMessage(message);
  }
  postHost() {
    const folders = (vscode4.workspace.workspaceFolders ?? []).map((folder) => ({
      name: folder.name,
      path: ["file", "vscode-remote"].includes(folder.uri.scheme) ? folder.uri.fsPath : folder.uri.path,
      scheme: folder.uri.scheme
    }));
    const workspace4 = folders.map((folder) => folder.name).join(", ");
    const host2 = vscode4.env.remoteName ? `Host remoto (${vscode4.env.remoteName})` : "Host locale";
    let machine;
    try {
      machine = (0, import_node_os3.hostname)();
    } catch {
    }
    const uri = vscode4.window.activeTextEditor?.document.uri;
    const activeFolder = uri && vscode4.workspace.getWorkspaceFolder(uri)?.uri.fsPath;
    const context = {
      endpoint: this.endpoint(),
      host: host2,
      workspace: workspace4,
      scope: "editor",
      folders,
      trusted: vscode4.workspace.isTrusted,
      ...supportsLocalProjectFolders() ? { localFolderPicker: true } : {},
      ...activeFolder ? { activeFolder } : {},
      ...machine ? { machine } : {},
      ...vscode4.env.remoteName ? { remoteName: vscode4.env.remoteName } : {}
    };
    return this.post({ type: "host-context", ...context });
  }
  async resolveWebviewView(view) {
    this.view = view;
    const assets = vscode4.Uri.joinPath(this.context.extensionUri, "web");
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
    const raw = Buffer.from(await vscode4.workspace.fs.readFile(vscode4.Uri.joinPath(assets, "index.html"))).toString("utf8");
    const nonce = (0, import_node_crypto2.randomBytes)(18).toString("base64");
    const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${view.webview.cspSource} data:; font-src ${view.webview.cspSource}; style-src ${view.webview.cspSource}; style-src-attr 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'none'; form-action 'none'; base-uri 'none';">`;
    view.webview.html = raw.replace(/<meta\s+http-equiv=["']Content-Security-Policy["'][^>]*>/gi, "").replace(/<head(?:\s[^>]*)?>/i, (match) => match + csp).replace(/(href|src)="(?:\/|\.\/)?(?:assets\/|web\/)?(app\.js|style\.css|favicon\.svg|logo\.png)(\?v=[a-f0-9]{16})?"/g, (_all, attribute, file, version) => `${attribute}="${view.webview.asWebviewUri(vscode4.Uri.joinPath(assets, file))}${version ?? ""}"`).replace(/<script\b/g, `<script nonce="${nonce}"`);
  }
  abortAll() {
    for (const controller of this.requests.values()) controller.abort();
    this.requests.clear();
    this.stream?.abort();
    this.stream = void 0;
  }
  async client() {
    const endpoint = this.endpoint(), token = await this.context.secrets.get(keyName(endpoint));
    if (!token) throw new GatewayNotConfigured("Collega il gateway con URL e chiave.");
    return new GatewayClient(endpoint, token);
  }
  async openProjectFolder(value) {
    if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,200}$/u.test(value)) throw new Error("Progetto non valido.");
    const response = await (await this.client()).request(
      "POST",
      `/api/projects/${value}/workspace/editor`,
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
    const endpoint = this.endpoint(), authKey = keyName(endpoint), token = await this.context.secrets.get(authKey);
    if (!token) throw new GatewayNotConfigured("Collega il gateway con URL e chiave.");
    const response = await new GatewayClient(endpoint, token).request(
      "GET",
      `/api/projects/${projectId}/local-editor`,
      void 0,
      AbortSignal.timeout(15e3)
    );
    const access2 = await boundedJson(response);
    if (!response.ok || !access2?.userId) throw new Error(access2?.error || "Progetto non disponibile.");
    const pref = "yed1z.localProjectFolder." + (0, import_node_crypto2.createHash)("sha256").update(JSON.stringify([endpoint, access2.userId, projectId])).digest("hex");
    const checkSession = async () => {
      if (this.endpoint() !== endpoint || await this.context.secrets.get(authKey) !== token) throw new Error("L\u2019accesso a YED1Z \xE8 cambiato. Ripeti la scelta.");
    };
    await checkSession();
    const saved = this.context.globalState.get(pref, void 0);
    if (action === "get") return saved;
    if (action === "open") {
      if (saved) await openLocalProjectFolder(saved);
      return saved;
    }
    if (access2.canChoose !== true) throw new Error("Serve un account abilitato alla chat per associare una cartella locale.");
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
      await vscode4.commands.executeCommand("workbench.view.extensions");
      return;
    }
    if ((message.type === "editorFolder" || message.type === "importSshConfig" || message.type === "chooseEditorFolder" || message.type === "openProjectFolder" || message.type === "localProjectFolder") && typeof message.id === "string" && message.id.length <= 120) {
      try {
        const data = message.type === "localProjectFolder" ? await this.localProjectFolder(message.projectId, message.action) : message.type === "openProjectFolder" ? await this.openProjectFolder(message.projectId) : message.type === "chooseEditorFolder" ? await chooseEditorFolder() : message.type === "editorFolder" ? await editorFolder(message.interactive !== false) : await importSshConfig();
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
      const path4 = message.path === "/" ? "/" : "/cockpit";
      await vscode4.env.openExternal(vscode4.Uri.parse(gatewayUrl(this.endpoint()) + path4));
      return;
    }
    if (message.type === "copyText") {
      const id2 = typeof message.id === "string" && message.id.length <= 120 ? message.id : void 0;
      try {
        if (typeof message.text !== "string" || Buffer.byteLength(message.text) > 16e6) throw new Error("Invalid clipboard payload");
        await vscode4.env.clipboard.writeText(message.text);
        if (id2) await this.post({ type: "api.result", id: id2, ok: true, status: 200 });
      } catch {
        if (id2) await this.post({ type: "api.result", id: id2, ok: false, status: 400, data: { code: "clipboard", error: "Copia negli appunti non riuscita." } });
      }
      return;
    }
    if (message.type === "openDiff" && typeof message.text === "string" && Buffer.byteLength(message.text) <= 2e6) {
      const document = await vscode4.workspace.openTextDocument({ language: "diff", content: message.text });
      await vscode4.window.showTextDocument(document, { preview: true });
      return;
    }
    if (message.type === "attachSelection") {
      await this.addSelection();
      return;
    }
    if (message.type === "saveFile") {
      try {
        if (typeof message.name !== "string" || typeof message.content !== "string" || Buffer.byteLength(message.content) > 16e6) throw new Error("File da esportare non valido o troppo grande.");
        const name = import_node_path3.default.basename(message.name.replace(/\\/g, "/")).replace(/[\x00-\x1f\x7f]/g, "").slice(0, 180);
        if (!name || name === "." || name === "..") throw new Error("Nome del file non valido.");
        const destination = await vscode4.window.showSaveDialog({ title: "Salva esportazione YED1Z", defaultUri: vscode4.Uri.file(name) });
        if (!destination) {
          await this.post({ type: "savedFile", ok: false, error: "Esportazione annullata." });
          return;
        }
        await vscode4.workspace.fs.writeFile(destination, Buffer.from(message.content, "utf8"));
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
        if (url.protocol === "https:" && !url.port && !url.username && !url.password && ["auth.openai.com", "auth0.openai.com", "chatgpt.com", "accounts.google.com"].includes(url.hostname)) await vscode4.env.openExternal(vscode4.Uri.parse(url.href));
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
        const destination = await vscode4.window.showSaveDialog({ title: "Salva consegna YED1Z", defaultUri: vscode4.Uri.file(name) });
        controller.signal.throwIfAborted();
        if (destination) await vscode4.workspace.fs.writeFile(destination, bytes);
        await this.post({ type: "api.result", id, ok: true, status: 200 });
        return;
      }
      const method = typeof message.method === "string" ? message.method : "GET";
      if (method === "POST" && endpointPath === "/api/logout") {
        const endpoint = this.endpoint();
        await this.configurePromise;
        if (endpoint !== this.endpoint()) throw new Error("Il gateway \xE8 cambiato durante la disconnessione.");
        await this.context.secrets.delete(keyName(endpoint));
        if (endpoint === this.endpoint()) this.abortAll();
        await this.post({ type: "api.result", id, ok: true, status: 200 });
        return;
      }
      const personalPreference = method === "PATCH" && ["/api/me/appearance", "/api/me/position"].includes(endpointPath) || method === "POST" && /^\/api\/me\/deliveries\/[a-zA-Z0-9_-]+\/read$/.test(endpointPath);
      if (method !== "GET" && !vscode4.workspace.isTrusted && !personalPreference) throw new Error("Rendi attendibile il workspace prima di inviare attivit\xE0 o file al gateway.");
      let body = message.body;
      if (method === "POST" && body && typeof body === "object" && !Array.isArray(body)) {
        const input = body;
        if (endpointPath === "/api/workbench/editor") body = { ...input, editor: await editorFolder(false).catch(() => void 0) ?? null };
        if (/^\/api\/conversations\/[a-zA-Z0-9_-]+\/(?:messages|rewrite)$/.test(endpointPath) && "editorScope" in input)
          body = { ...input, editorScope: await editorFolder(false).catch(() => void 0) ?? null };
      }
      if ((method === "POST" && ["/api/accounts", "/api/connections"].includes(endpointPath) || method === "PATCH" && /^\/api\/accounts\/[a-zA-Z0-9_-]+$/.test(endpointPath)) && body && typeof body === "object" && !Array.isArray(body)) {
        const account = { ...body };
        if (account.requestSecret === true) {
          const secret = await vscode4.window.showInputBox({ title: "YED1Z \xB7 Chiave del provider", prompt: "La chiave viene inviata al gateway e non entra nel webview.", password: true, ignoreFocusOut: true });
          if (!secret) throw new Error("Inserimento della chiave annullato.");
          account.secret = secret;
        }
        delete account.requestSecret;
        body = account;
      }
      if ((method === "POST" && endpointPath === "/api/git-profiles" || method === "PATCH" && /^\/api\/git-profiles\/[a-zA-Z0-9_-]+$/.test(endpointPath)) && body && typeof body === "object" && !Array.isArray(body)) {
        const profile = { ...body };
        if (profile.requestSecret === true) {
          const token = await vscode4.window.showInputBox({ title: "YED1Z \xB7 Token Git", prompt: "La credenziale viene inviata al gateway configurato e non entra nel webview.", password: true, ignoreFocusOut: true, validateInput: (value) => value.length > 16e3 ? "Token troppo lungo." : !value.trim() ? "Inserisci il token o annulla." : null });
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
          const code = await vscode4.window.showInputBox({ title: "YED1Z \xB7 Risposta di autorizzazione", prompt: "Incolla il codice o URL restituito dal provider dopo il login.", password: true, ignoreFocusOut: true, validateInput: (value) => value.trim().length > 4096 ? "Risposta troppo lunga." : null });
          if (!code?.trim()) throw new Error("Inserimento del codice annullato.");
          response2.code = code.trim();
        }
        delete response2.requestCode;
        body = response2;
      }
      const response = await (await this.client()).request(method, endpointPath, body, controller.signal);
      let data;
      try {
        data = await boundedJson(response);
      } catch {
        data = { error: `Il gateway ha risposto HTTP ${response.status}.`, code: "invalid_response" };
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
    let value;
    if (saved.length && typeof vscode4.window.showQuickPick === "function") {
      const choices = saved.map((endpoint2) => ({ label: endpoint2, description: endpoint2 === this.endpoint() ? "Gateway in uso" : "Gateway salvato", endpoint: endpoint2 }));
      const pick = await vscode4.window.showQuickPick([...choices, { label: "Aggiungi un gateway", description: "", endpoint: "" }], { title: "YED1Z \xB7 Gateway dell\u2019editor" });
      if (!pick) return;
      value = pick.endpoint || void 0;
    }
    if (!value) value = await vscode4.window.showInputBox({ title: "YED1Z \xB7 Collega Control Room", value: this.endpoint(), prompt: "Indirizzo del portale YED1Z. In Remote SSH, localhost indica l\u2019host remoto dell\u2019estensione.", ignoreFocusOut: true, validateInput: (value2) => {
      try {
        gatewayUrl(value2);
        return null;
      } catch (error) {
        return error.message;
      }
    } });
    if (!value) return;
    const endpoint = gatewayUrl(value), previous = await this.context.secrets.get(keyName(endpoint));
    const entered = await vscode4.window.showInputBox({ title: "YED1Z \xB7 Chiave personale", password: true, ignoreFocusOut: true, prompt: previous ? "Lascia vuoto per conservare la chiave salvata." : "La chiave resta in VS Code SecretStorage." });
    if (entered === void 0) return;
    const token = entered || previous;
    if (!token) return;
    try {
      const response = await new GatewayClient(endpoint, token).request("GET", "/api/bootstrap", void 0, AbortSignal.timeout(15e3));
      if (!response.ok) throw new Error(`Connessione HTTP ${response.status}. Verifica URL e chiave.`);
      await boundedJson(response);
      this.abortAll();
      await this.context.secrets.store(keyName(endpoint), token);
      await this.context.globalState.update("yed1z.endpoint", endpoint);
      await this.context.globalState.update("yed1z.endpoints", [endpoint, ...saved.filter((item) => item !== endpoint)].slice(0, 25));
      await this.postHost();
      await this.post({ type: "configured" });
      void vscode4.window.showInformationMessage("YED1Z \xE8 collegato. Progetti, conversazioni e squadre sono condivisi con il portale.");
    } catch (error) {
      void vscode4.window.showErrorMessage(error instanceof Error ? error.message : "Gateway non raggiungibile.");
    }
  }
  async addSelection() {
    if (!vscode4.workspace.isTrusted) {
      void vscode4.window.showErrorMessage("Rendi attendibile il workspace prima di trasferire una selezione.");
      return;
    }
    const editor = vscode4.window.activeTextEditor;
    if (!editor || editor.selection.isEmpty) return;
    const content = editor.document.getText(editor.selection);
    if (Buffer.byteLength(content) > 1e6) {
      void vscode4.window.showErrorMessage("La selezione supera 1 MB.");
      return;
    }
    await vscode4.commands.executeCommand("haloforge.chat.focus");
    await this.post({ type: "selection", name: vscode4.workspace.asRelativePath(editor.document.uri), content });
  }
  async openPortal() {
    await vscode4.env.openExternal(vscode4.Uri.parse(gatewayUrl(this.endpoint()) + "/control"));
  }
  dispose() {
    this.hostSubscription.dispose();
    this.abortAll();
  }
};
function activate(context) {
  const view = new CommandView(context);
  context.subscriptions.push(
    view,
    vscode4.window.registerWebviewViewProvider("haloforge.chat", view, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode4.commands.registerCommand("haloforge.open", () => vscode4.commands.executeCommand("haloforge.chat.focus")),
    vscode4.commands.registerCommand("yed1z.configure", () => view.configure()),
    vscode4.commands.registerCommand("haloforge.addSelection", () => view.addSelection()),
    vscode4.commands.registerCommand("yed1z.openPortal", () => view.openPortal())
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
