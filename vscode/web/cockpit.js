"use strict";
(() => {
  // web/ui/icons.ts
  var paths = {
    activity: "M2 12h4l3-8 5 16 3-8h5",
    appearance: "M12 3a9 9 0 1 0 0 18V3zm0 0a9 9 0 0 1 0 18",
    arrow: "M5 12h14m-6-6 6 6-6 6",
    back: "M20 12H4m7-7-7 7 7 7",
    book: "M3 3h6a3 3 0 0 1 3 3v15a3 3 0 0 0-3-3H3zM21 3h-6a3 3 0 0 0-3 3v15a3 3 0 0 1 3-3h6z",
    check: "m5 12 4 4L19 6",
    checkSquare: "M9 11l3 3L22 4M21 12v8H3V2h12",
    chevron: "M9 5l7 7-7 7",
    chip: "M6 6h12v12H6zM9 9h6v6H9zM9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4",
    close: "m6 6 12 12M6 18 18 6",
    cloud: "M6 18a4 4 0 0 1-1-8 7 7 0 0 1 13-2 5 5 0 0 1 0 10z",
    code: "m8 6-6 6 6 6M16 6l6 6-6 6M14 3l-4 18",
    conversations: "M3 4h18v13H9l-6 4z M7 8h10 M7 12h7",
    copy: "M8 8h13v13H8zM16 5V2H2v14h3",
    down: "m6 9 6 6 6-6",
    download: "M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5",
    edit: "m15 4 5 5M3 21l6-1L21 8a3 3 0 0 0-5-5L4 15z",
    clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3 2",
    explorer: "M8 3H4v18h13V8H8z M8 3v5h9 M8 3h8l5 5v10",
    eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
    eyeOff: "M3 3l18 18 M10 5.2c6-1.6 12 6.8 12 6.8s-1.1 2-3.1 3.8 M6.2 6.5A25 25 0 0 0 2 12s4 7 10 7a11 11 0 0 0 4.6-1.2 M9.5 10.1a3 3 0 0 0 4.4 4.4",
    file: "M14 2H5v20h14V7zM14 2v6h5M8 12h8M8 16h6",
    image: "M2 4h20v16H2zM2 17l5-5 3 3 6-7 6 7M10 9a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
    filePlus: "M14 2H5v20h14V7zM14 2v6h5M9 15h6M12 12v6",
    keyboard: "M3 6h18v12H3zM6 9h1m4 0h1m4 0h1M6 12h1m4 0h1m4 0h1M7 15h10",
    folder: "M3 5h6l2 2h10v13H3z",
    archive: "M3 4h18v4H3z M5 8v12h14V8 M10 12h4",
    folderPlus: "M3 5h6l2 2h10v13H3z M12 10v7m-3.5-3.5h7",
    git: "M6 6v11a3 3 0 0 0 3 3h5 M6 9h9a3 3 0 0 0 3-3 M8 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M20 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M18 20a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
    grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
    home: "m3 10 9-7 9 7M5 9v12h14V9M9 21v-7h6v7",
    info: "M12 8h.01M12 11v6M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0",
    layers: "m12 3 10 6-10 6L2 9zM2 15l10 6 10-6M2 12l10 6 10-6",
    left: "M4 4h16v16H4z M9 4v16",
    link: "M10 14l4-4 M8 10l-3 3a4.25 4.25 0 0 0 6 6l3-3 M16 14l3-3a4.25 4.25 0 0 0-6-6l-3 3",
    lock: "M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3",
    login: "M14 3h7v18h-7 M2 12h13m-4-4 4 4-4 4",
    logout: "M9 3H3v18h6M9 12h13m-4-4 4 4-4 4",
    menu: "M4 6h16M4 12h16M4 18h16",
    moon: "M20.8 13a8.5 8.5 0 0 1-9.9-9.9A9 9 0 1 0 20.8 13z",
    more: "M5 12h.2 M12 12h.2 M19 12h.2",
    paperclip: "m8 13 7-7a3 3 0 0 1 4 4l-9 9a5 5 0 0 1-7-7l9-9M6 15l9-9",
    pause: "M7 4v16M17 4v16",
    people: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-4M16 3a4 4 0 0 1 0 8",
    person: "M19 21v-2a7 5 0 0 0-14 0v2 M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
    play: "m6 3 15 9-15 9z",
    plug: "M8 3v5M16 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v5",
    plus: "M12 5v14M5 12h14",
    refresh: "M20 7v5h-5M4 17v-5h5M6 6a8 8 0 0 1 13 2M18 18A8 8 0 0 1 5 16",
    remote: "M3 3h18v13H3z M8 21h8 M12 16v5 M6 7l3 3-3 3 M12 12h5",
    right: "M4 4h16v16H4z M15 4v16",
    rocket: "M14 4c3-2 6-2 6-2s0 3-2 6l-6 6-5-5zM8 8l-4 1-2 4 5-1M14 14l-1 5-4 2 1-6M5 16l-2 5 5-2M14 6h.01",
    search: "M21 21l-6-6M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0",
    server: "M4 3h16v7H4zM4 14h16v7H4zM7 6h.01M7 17h.01M11 6h6M11 17h6",
    settings: "M10 2h4l.5 3 2 1.2 2.8-1 2 3.5-2.2 2v2.6l2.2 2-2 3.5-2.8-1-2 1.2-.5 3h-4l-.5-3-2-1.2-2.8 1-2-3.5 2.2-2v-2.6l-2.2-2 2-3.5 2.8 1 2-1.2z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
    share: "M8 11l8-5M8 13l8 5 M8 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M22 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M22 19a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
    shield: "m12 2 8 4v6c0 5-8 10-8 10S4 17 4 12V6zM8 12l3 3 5-6",
    sliders: "M3 6h4m4 0h10M3 17h10m4 0h4 M9 3v6m6 5v6",
    stop: "M5 5h14v14H5z",
    sun: "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
    terminal: "m4 5 6 7-6 7M12 19h8",
    trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7",
    up: "m6 15 6-6 6 6M12 9v12",
    upload: "M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"
  };
  function createIcon(document2, name) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document2.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "icon");
    svg.setAttribute("data-icon", name);
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    const path = document2.createElementNS(ns, "path");
    path.setAttribute("d", paths[name]);
    svg.append(path);
    return svg;
  }

  // web/appearance.ts
  function localAppearance(win) {
    try {
      const theme2 = win.localStorage.getItem("theme");
      const crt = win.localStorage.getItem("crt");
      const motion = crt === "false" ? "off" : crt === "true" ? "on" : win.localStorage.getItem("yed1z.motion");
      return {
        ...theme2 === "dark" || theme2 === "light" || theme2 === "system" ? { theme: theme2 } : {},
        ...motion === "on" || motion === "off" ? { motion } : {}
      };
    } catch {
      return {};
    }
  }
  function storeAppearance(win, appearance2) {
    try {
      if (appearance2.theme) win.localStorage.setItem("theme", appearance2.theme);
      if (appearance2.motion) {
        win.localStorage.setItem("crt", String(appearance2.motion === "on"));
        win.localStorage.setItem("yed1z.motion", appearance2.motion);
      }
    } catch {
    }
  }
  function createAppearance(win, render, native = false) {
    const dark = win.matchMedia?.("(prefers-color-scheme: dark)");
    const reduced = win.matchMedia?.("(prefers-reduced-motion: reduce)");
    let preference = localAppearance(win);
    const apply = () => {
      const body = win.document.body, editorKind = body.dataset.vscodeThemeKind;
      const editorTheme = native ? editorKind === "vscode-light" || editorKind === "vscode-high-contrast-light" || body.classList.contains("vscode-light") || body.classList.contains("vscode-high-contrast-light") ? "light" : editorKind === "vscode-dark" || editorKind === "vscode-high-contrast" || body.classList.contains("vscode-dark") || body.classList.contains("vscode-high-contrast") ? "dark" : void 0 : void 0;
      const theme2 = preference.theme === "dark" || preference.theme === "light" ? preference.theme : editorTheme ?? (dark?.matches === false ? "light" : "dark");
      const motion = preference.motion !== "off" && !reduced?.matches;
      const html = win.document.documentElement;
      html.dataset.theme = theme2;
      html.dataset.motion = motion ? "on" : "off";
      render(motion);
    };
    const storage = (event) => {
      if (event.key === null || ["theme", "crt", "yed1z.motion"].includes(event.key)) {
        preference = localAppearance(win);
        apply();
      }
    };
    const Observer = win.document.defaultView?.MutationObserver;
    const editorThemeObserver = native && Observer ? new Observer(apply) : void 0;
    editorThemeObserver?.observe(win.document.body, { attributes: true, attributeFilter: ["class", "data-vscode-theme-kind"] });
    dark?.addEventListener("change", apply);
    reduced?.addEventListener("change", apply);
    win.addEventListener("storage", storage);
    apply();
    return {
      get value() {
        return { theme: preference.theme ?? "system", motion: preference.motion ?? "on" };
      },
      get reduced() {
        return reduced?.matches === true;
      },
      update(change) {
        preference = { ...preference, ...change };
        storeAppearance(win, change);
        apply();
      },
      dispose() {
        editorThemeObserver?.disconnect();
        dark?.removeEventListener("change", apply);
        reduced?.removeEventListener("change", apply);
        win.removeEventListener("storage", storage);
      }
    };
  }

  // web/cockpit.ts
  var field = (id) => document.getElementById(id);
  var el = (tag, value = "", className = "") => {
    const e = document.createElement(tag);
    e.textContent = value;
    e.className = className;
    return e;
  };
  var measure = (n, unit = "", scale = 1) => typeof n === "number" && Number.isFinite(n) ? (n / scale).toLocaleString("it-IT", { maximumFractionDigits: 1 }) + unit : "\u2014";
  var theme = field("theme");
  var systemDark = window.matchMedia("(prefers-color-scheme: dark)");
  var appearance = createAppearance(window, () => {
    const nextLight = document.documentElement.dataset.theme === "dark";
    theme.replaceChildren(createIcon(document, nextLight ? "sun" : "moon"));
    theme.title = nextLight ? "Attiva il tema chiaro" : "Attiva il tema scuro";
    theme.setAttribute("aria-label", theme.title);
  });
  var appearanceRevision = 0;
  var appearanceQueue = Promise.resolve();
  function changeAppearance(change) {
    if (change) {
      appearanceRevision++;
      appearance.update(change);
    }
    const revision = appearanceRevision;
    appearanceQueue = appearanceQueue.then(async () => {
      try {
        const options = change ? { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) } : { cache: "no-store" };
        const response = await fetch("/api/me/appearance", options);
        const saved = response.ok ? await response.json() : void 0;
        if (saved && revision === appearanceRevision) appearance.update(saved);
      } catch {
      }
    });
  }
  theme.onclick = () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    changeAppearance({ theme: next === (systemDark.matches ? "dark" : "light") ? "system" : next });
  };
  changeAppearance();
  var status = { online: "In linea", offline: "Fuori linea", unknown: "Da verificare", stale: "Campione precedente", standby: "Motore non pronto", ready: "Pronto" };
  function tile(label, value) {
    const item = el("div", "", "metric");
    item.append(el("span", label), el("strong", value));
    return item;
  }
  var pendingAction = "start";
  var pending;
  var loading = false;
  var generation = 0;
  var controller;
  function summary(data) {
    const { activity, totals, lastMeasured } = data.stats;
    field("metrics").replaceChildren(
      tile("Chiamate API completate", measure(activity.api.completed)),
      tile("Chiamate harness completate", measure(activity.harness.completed)),
      tile("Token misurati", measure(totals.total_tokens)),
      tile("Ultimo primo token", measure(lastMeasured.ttft_ms?.value, " ms")),
      tile("Ultimo decode", measure(lastMeasured.decode_tps?.value, " tok/s"))
    );
    field("node-count").textContent = data.nodes.length + " nodi";
    field("fleet").replaceChildren(...data.nodes.map((node) => {
      const t = data.telemetry.find((t2) => t2.nodeId === node.id), tag = t?.status ?? "unknown";
      const item = el("article"), list = el("dl");
      item.append(el("span", status[tag], "state " + tag), el("h3", node.label), list);
      for (const [label, value] of [["CPU", measure(t?.cpuPercent, "%")], ["GPU", measure(t?.gpuPercent, "%")], ["Temperatura GPU", measure(t?.gpuTempC, " \xB0C")], ["Potenza GPU", measure(t?.gpuPowerW, " W")], ["RAM usata", measure(t?.ramUsedBytes, " GiB", 2 ** 30)], ["RAM totale", measure(t?.ramTotalBytes, " GiB", 2 ** 30)], ["VRAM usata", measure(t?.gpuMemoryUsedBytes, " GiB", 2 ** 30)]]) list.append(el("dt", label), el("dd", value));
      if (t?.observedAt) item.append(el("small", new Date(t.observedAt).toLocaleTimeString("it-IT")));
      return item;
    }));
    const nodeNames = new Map(data.nodes.map((node) => [node.id, node.label]));
    field("links").replaceChildren(...data.links.map((l) => el("span", (nodeNames.get(l.from) ?? l.from) + " \u2194 " + (nodeNames.get(l.to) ?? l.to) + " \xB7 " + l.label)));
    const parent = field("engines");
    for (const engine of data.engines) {
      let row = Array.from(parent.children).find((r) => r.dataset.engine === engine.id);
      if (!row) {
        row = el("div", "", "engine");
        row.dataset.engine = engine.id;
        const actions = el("div", "", "engine-actions");
        row.append(el("strong", engine.label), el("span", "", "state"), actions);
        if (engine.switchable) {
          const b = el("button", "Attiva");
          b.onclick = () => void activate(engine.id);
          actions.append(b);
        }
        if (engine.canStop) {
          const b = el("button", "Arresta");
          b.onclick = () => void activate(engine.id, "stop");
          actions.append(b);
        }
        parent.append(row);
      }
      const state = row.children[1];
      state.textContent = status[engine.status] ?? engine.status;
      state.className = "state " + engine.status;
    }
    field("stamp").textContent = "Aggiornato alle " + (/* @__PURE__ */ new Date()).toLocaleTimeString("it-IT");
  }
  async function refresh() {
    if (loading) return;
    loading = true;
    try {
      const r = await fetch("/api/dashboard", { cache: "no-store" });
      if (r.status === 401) field("access").hidden = false;
      if (!r.ok) throw Error("Monitor in attesa del collegamento");
      summary(await r.json());
    } catch (e) {
      field("stamp").textContent = e.message;
    } finally {
      loading = false;
    }
  }
  async function activate(id, action = "start") {
    if (controller) return;
    controller = new AbortController();
    const n = ++generation;
    field("feedback").textContent = "Verifica e prenotazione del motore\u2026";
    try {
      const r = await fetch("/api/switch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ providerId: id, action }), signal: controller.signal });
      if (r.status === 401) {
        pending = id;
        pendingAction = action;
        field("access").hidden = false;
        field("credential").focus();
        field("feedback").textContent = "Accedi per attivare il motore.";
        return;
      }
      const data = await r.json();
      if (!r.ok) throw Error(data.error);
      field("feedback").textContent = data.stopped ? "Motore arrestato" : "Motore pronto \xB7 " + data.model;
      await refresh();
    } catch (e) {
      if (n === generation) field("feedback").textContent = e.message;
    } finally {
      controller = void 0;
    }
  }
  field("access").onsubmit = async (event) => {
    event.preventDefault();
    const input = field("credential");
    try {
      const response = await fetch("/api/auth/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ admin_key: input.value }) });
      input.value = "";
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      field("access").hidden = true;
      changeAppearance();
      const id = pending;
      pending = void 0;
      if (id) await activate(id, pendingAction);
      else await refresh();
    } catch (e) {
      field("feedback").textContent = e.message;
    }
  };
  field("dismiss").onclick = () => {
    field("credential").value = "";
    pending = void 0;
    field("access").hidden = true;
  };
  void refresh();
  setInterval(() => {
    if (!document.hidden) void refresh();
  }, 4e3);
})();
