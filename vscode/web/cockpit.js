"use strict";
(() => {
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
    theme.textContent = nextLight ? "\u2600" : "\u263E";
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
    field("links").replaceChildren(...data.links.map((l) => el("span", l.from + " \u2194 " + l.to + " \xB7 " + l.label)));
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
