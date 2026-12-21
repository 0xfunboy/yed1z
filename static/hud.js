"use strict";
var ClassicHud = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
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
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // web/classic-hud.ts
  var classic_hud_exports = {};
  __export(classic_hud_exports, {
    chooseScope: () => chooseScope,
    dailyBreakdown: () => dailyBreakdown,
    engineLabel: () => engineLabel,
    forgetNetwork: () => forgetNetwork,
    operatorDialogIcons: () => operatorDialogIcons,
    readings: () => readings,
    routes: () => routes
  });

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

  // web/classic-hud.ts
  function operatorDialogIcons(doc, language, visible) {
    const input = doc.querySelector("#admin-key-input");
    const visibility = doc.getElementById("btn-toggle-key-eye");
    const close = doc.querySelector(".modal-close-btn");
    if (input && visibility) {
      input.type = visible ? "text" : "password";
      const label = language === "it" ? visible ? "Nascondi chiave" : "Mostra chiave" : visible ? "Hide key" : "Show key";
      visibility.title = label;
      visibility.setAttribute("aria-label", label);
      visibility.replaceChildren(createIcon(doc, visible ? "eyeOff" : "eye"));
    }
    if (close) {
      close.title = language === "it" ? "Chiudi (Esc)" : "Close (Esc)";
      close.setAttribute("aria-label", close.title);
      if (!close.firstElementChild) close.replaceChildren(createIcon(doc, "close"));
    }
  }
  var byId = (id) => document.getElementById(id);
  var numeric = (value) => typeof value === "number" && Number.isFinite(value);
  var number = (value, lang, decimals = 1) => value.toLocaleString(lang, { maximumFractionDigits: decimals });
  var copy = {
    it: { last: "Ultimo", observed: "Misurato", unknown: "Nessuna misura", scope: "inferenze misurate", noTiming: "In attesa di una misura di inferenza", api: "API", harness: "Harness", active: "in corso", finished: "completate", runs: "run attive", offline: "Scollegato", waiting: "In attesa", other: "Altri", online: "Online", stale: "Ultimo campione", nodes: "nodi online", standby: "Standby", ready: "Pronto" },
    en: { last: "Last", observed: "Measured", unknown: "No reading", scope: "measured inferences", noTiming: "Waiting for an inference measurement", api: "API", harness: "Harness", active: "in flight", finished: "completed", runs: "active runs", offline: "Disconnected", waiting: "Waiting", other: "Other", online: "Online", stale: "Last sample", nodes: "nodes online", standby: "Standby", ready: "Ready" }
  };
  function stamp(iso, lang) {
    const time = Date.parse(iso ?? "");
    return Number.isFinite(time) ? new Date(time).toLocaleString(lang, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }) : "";
  }
  function text(id, value) {
    const el = byId(id);
    if (el && el.textContent !== value) el.textContent = value;
  }
  function field(id, value, when, historical, lang, provenance) {
    const el = byId(id);
    if (!el) return;
    const at = stamp(when, lang);
    const label = at ? [historical ? copy[lang].last : void 0, provenance ?? (historical ? void 0 : copy[lang].observed), at].filter(Boolean).join(" \xB7 ") : "";
    el.title = label || (value === "\u2014" ? copy[lang].unknown : "");
    el.replaceChildren(value);
    if (historical && value !== "\u2014" && at) {
      const small = document.createElement("small");
      small.className = "reading-time";
      small.textContent = [copy[lang].last, at].join(" \xB7 ");
      el.append(small);
    }
  }
  var nodeIds = [["node01", "strix01"], ["node02", "strix02"], ["aireward", "aireward"]];
  function nodes(data, lang, connected, dial, bar) {
    const l = copy[lang];
    if (data.nodes?.length) {
      const names = new Map(data.nodes.map((node) => [node.id, node.label]));
      for (const label of document.querySelectorAll("[data-server-node]")) {
        const name = names.get(label.dataset.serverNode ?? "");
        if (name && label.textContent !== name) label.textContent = name;
      }
    }
    let online = 0;
    for (const [prefix, id] of nodeIds) {
      const n = data.upstreamTelemetry?.find((n2) => n2.nodeId === id);
      const live = connected && n?.status === "online";
      if (live) online++;
      const fan = prefix === "aireward" && numeric(n?.gpuFanPercent) ? "gpuFanPercent" : "fanRpm";
      const estimate = prefix !== "aireward" ? n?.fanEstimate : void 0;
      const useEstimate = estimate && !numeric(n?.fanRpm);
      const metrics = [
        ["temp-val", "cpuTempC", "\xB0C", "temp", 105],
        ["cpu-temp-val", "cpuTempC", "\xB0C", "cpu-temp", 105],
        ["gpu-temp", "gpuTempC", "\xB0C"],
        ["gpu-temp-val", "gpuTempC", "\xB0C", "gpu-temp", 100],
        ["power-val", "gpuPowerW", " W", "power", prefix === "aireward" ? 350 : 140],
        ["gpu-load", "gpuPercent", "%"],
        ["sclk", "gpuClockMHz", " MHz"],
        ["nvme-temp", "nvmeTempC", "\xB0C"],
        ["fan-val", fan, fan === "fanRpm" ? " RPM" : "%", "fan", fan === "fanRpm" ? 5e3 : 100]
      ];
      for (const [suffix, key, unit, dialId, max] of metrics) {
        const fanEstimate = key === fan && useEstimate ? estimate : void 0;
        const v = fanEstimate?.rpm ?? n?.[key];
        const observed = fanEstimate?.observedAt ?? n?.metricObservedAt?.[key] ?? n?.observedAt;
        const provenance = fanEstimate ? lang === "it" ? "Stima" : "Estimate" : void 0;
        field(prefix + "-" + suffix, numeric(v) ? number(v, lang) + unit : "\u2014", numeric(v) ? observed : void 0, !live || observed !== n?.observedAt, lang, provenance);
        if (fanEstimate) {
          const el = byId(prefix + "-" + suffix);
          if (el) el.title += " \xB7 " + (lang === "it" ? "Curva storica" : "Legacy curve") + " \xB7 Tctl " + number(fanEstimate.cpuTempC, lang) + " \xB0C \xB7 APU " + number(fanEstimate.apuPowerW, lang) + " W";
        }
        if (fan === "fanRpm" && key === fan && !numeric(v) && n?.status === "online") {
          const name = lang === "it" ? "RPM non esposti" : "RPM unavailable";
          text(prefix + "-" + suffix, name);
          const el = byId(prefix + "-" + suffix);
          if (el) el.title = name;
        }
        if (dialId && max) {
          const canvas = byId("dial-" + prefix + "-" + dialId);
          if (!canvas) continue;
          const strixFan = key === "fanRpm" && prefix !== "aireward";
          dial(canvas.id, numeric(v) ? v : NaN, 0, max, unit, strixFan ? 3500 : max * 0.82, strixFan ? 4400 : max * 0.93);
        }
      }
      for (const [key, used, total] of [["ram", "ramUsedBytes", "ramTotalBytes"], ["disk", "diskUsedBytes", "diskTotalBytes"], ["vram", "gpuMemoryUsedBytes", "gpuMemoryTotalBytes"]]) {
        const u = n?.[used], t = n?.[total];
        const times = [used, total].filter((k) => numeric(n?.[k])).map((k) => n?.metricObservedAt?.[k] ?? n?.observedAt).filter((at) => !!at).sort();
        const label = numeric(u) || numeric(t) ? [u, t].map((v) => numeric(v) ? number(v / 2 ** 30, lang) : "\u2014").join(" / ") + " GiB" : "\u2014";
        field(prefix + "-" + key + "-text", label, times[0], !live || times[0] !== n?.observedAt, lang);
        bar(prefix + "-" + key + "-leds", numeric(t) && t > 0 && numeric(u) ? u * 100 / t : 0);
      }
      const pill = byId(prefix + "-alert-pill");
      if (pill) {
        pill.className = "alert-pill-retro alert-" + (live ? "healthy" : "warn");
        pill.textContent = live ? l.online : n?.status === "offline" || !connected ? l.offline : n?.observedAt ? l.stale : l.waiting;
        pill.title = stamp(n?.observedAt, lang);
      }
    }
    text("hud-nodes-online", connected ? online + " / " + nodeIds.length + " " + l.nodes : l.offline);
    for (const [id, target] of [["tb", "link-rtt-val"], ["lan", "lan-rtt-val"]]) {
      const link = data.links?.find((l2) => l2.id === id);
      const speed = link?.speedMbps;
      const rate = numeric(speed) ? speed >= 1e3 ? number(speed / 1e3, lang) + " Gbps" : number(speed, lang) + " Mbps" : void 0;
      const destination = connected ? id === "tb" ? link?.subnet ?? link?.address : link?.address : void 0;
      const label = [rate, destination ? "[" + destination + "]" : void 0].filter(Boolean).join(" ") || "\u2014";
      field(id === "tb" ? "link-speed-val" : "lan-speed-val", label, link?.speedObservedAt, !connected || link?.rttStatus !== "online" || link?.speedObservedAt !== link?.rttObservedAt, lang);
      const value = link?.rttMs;
      field(target, numeric(value) ? number(value, lang, 3) + " ms" : "\u2014", link?.rttObservedAt, !connected || link?.rttStatus !== "online", lang);
    }
  }
  var networkTraces = /* @__PURE__ */ new Map();
  var chosenMode;
  function chooseScope(mode) {
    chosenMode = mode;
  }
  function forgetNetwork() {
    networkTraces.clear();
  }
  function collectNetwork(links, connected) {
    for (const id of ["tb", "lan"]) {
      const stream = networkTraces.get(id) ?? { points: [], interrupted: false };
      networkTraces.set(id, stream);
      const link = links.find((item) => item.id === id);
      const live = connected && link?.rttStatus === "online";
      const at = link?.rttObservedAt, value = link?.rttMs;
      if (at && Number.isFinite(Date.parse(at)) && numeric(value) && (!stream.points.length || Date.parse(at) > Date.parse(stream.points.at(-1).at))) {
        stream.points.push({ at, value, breakBefore: stream.interrupted || !live });
        if (stream.points.length > 120) stream.points.shift();
        stream.interrupted = !live;
      } else if (!live) {
        stream.interrupted = true;
      }
    }
  }
  function drawScope(samples, lang) {
    const points = samples.filter((s) => numeric(s.decode_tps) || numeric(s.prefill_tps));
    const mode = chosenMode ?? (points.length ? "throughput" : "network");
    for (const m of ["throughput", "network"]) byId("scope-" + m)?.setAttribute("aria-pressed", String(mode === m));
    const canvas = byId("osc-canvas");
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const network = mode === "network";
    text("scope-ch1", network ? "USB4" : "Decode");
    text("scope-ch2", network ? "LAN" : "Prefill");
    const traces = network ? ["tb", "lan"].map((id) => networkTraces.get(id)?.points ?? []) : ["decode_tps", "prefill_tps"].map((field2) => points.flatMap((s, i) => numeric(s[field2]) ? [{ at: s.created, value: s[field2], breakBefore: !numeric(points[i - 1]?.[field2]), index: i }] : []));
    const networkTimes = network ? traces.flatMap((line) => line.map((p) => Date.parse(p.at))) : [];
    const latest = network ? networkTimes.length ? new Date(Math.max(...networkTimes)).toISOString() : void 0 : points.at(-1)?.created;
    const oldest = networkTimes.length ? Math.min(...networkTimes) : 0, newest = networkTimes.length ? Math.max(...networkTimes) : 0;
    const quantity = network ? networkTimes.length : points.length;
    const unit = network ? lang === "it" ? "letture RTT" : "RTT readings" : copy[lang].scope;
    const empty = network ? lang === "it" ? "In attesa di una misura RTT" : "Waiting for an RTT reading" : copy[lang].noTiming;
    text("scope-caption", quantity ? quantity + " " + unit + " \xB7 " + stamp(latest, lang) : empty);
    canvas.setAttribute("aria-label", byId("scope-caption")?.textContent ?? "");
    const width = Math.max(1, Math.round(canvas.clientWidth || 300)), height = Math.max(1, Math.round(canvas.clientHeight || 150));
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const max = Math.max(network ? 1e-3 : 1, ...traces.flatMap((line) => line.map((p) => p.value)));
    text("scope-scale", quantity ? "0\u2013" + number(max, lang, network ? 3 : 1) + (network ? " ms" : " tok/s") : "");
    for (const [index, line] of traces.entries()) {
      ctx.strokeStyle = ctx.fillStyle = index === 0 ? "#50edac" : "#b8a3ff";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      line.forEach((p, i) => {
        const position = network ? newest === oldest ? 0.5 : (Date.parse(p.at) - oldest) / (newest - oldest) : points.length === 1 ? 0.5 : p.index / (points.length - 1);
        const x = 5 + position * (width - 10), y = height - 5 - (height - 12) * p.value / max;
        if (!i || p.breakBefore) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
      });
      ctx.stroke();
    }
  }
  function inference(data, lang, connected) {
    const c = copy[lang], s = data.stats, a = s?.activity;
    const samples = s?.samples ?? (s?.latest ? [s.latest] : []);
    collectNetwork(data.links ?? [], connected);
    drawScope(samples, lang);
    const metrics = [
      ["decode_tps", ["wf-tps-val", "osc-decode-val"], " tok/s"],
      ["prefill_tps", ["osc-prefill-val"], " tok/s"],
      ["ttft_ms", ["wf-ttft-val"], " ms"]
    ];
    for (const [key, targets, unit] of metrics) {
      const measured = s?.lastMeasured?.[key];
      const sample = measured ?? [...samples].reverse().find((row) => numeric(row[key]));
      const value = measured?.value ?? sample?.[key];
      for (const id of targets) {
        field(id, numeric(value) ? number(value, lang) + unit : "\u2014", sample?.created, true, lang);
        const el = byId(id);
        if (el && sample?.source) el.title += " \xB7 " + c[sample.source];
      }
    }
    const spec = data.speculative;
    for (const id of ["osc-acc-val", "wf-acc-val"]) {
      const el = byId(id);
      field(id, numeric(spec?.percent) ? number(spec.percent, lang) + "%" : "\u2014", spec?.observedAt, !connected || spec?.status !== "online", lang);
      if (el && spec) {
        const detail = lang === "it" ? "accettati/proposti dall\u2019avvio del motore" : "accepted/drafted since engine startup";
        el.title += " \xB7 " + spec.accepted + "/" + spec.drafted + " " + detail + " \xB7 " + spec.providerId + (spec.model ? " / " + spec.model : "");
      }
    }
    const legacy = s?.legacy;
    const summary = byId("legacy-totals");
    if (summary) {
      summary.hidden = !legacy;
      if (legacy) {
        const label = lang === "it" ? "Storico importato" : "Imported history";
        const requests = lang === "it" ? "richieste" : "requests";
        const total = legacy.totals;
        summary.textContent = label + (legacy.importedAt ? " \xB7 " + stamp(legacy.importedAt, lang) : "") + " \xB7 " + (numeric(total?.total_requests) ? number(total.total_requests, lang) : "\u2014") + " " + requests + " \xB7 " + (numeric(total?.total_tokens) ? number(total.total_tokens, lang) : "\u2014") + " token";
      } else summary.textContent = "";
    }
    text("wf-inflight-val", numeric(data.in_flight) ? number(data.in_flight, lang) + " REQ" : "\u2014");
    for (const source of ["api", "harness"]) {
      const counts = a?.[source], active = source === "api" ? a?.api.inFlight : a?.harness.activeRuns;
      const summary2 = counts && numeric(active) ? number(active, lang) + " " + (source === "api" ? c.active : c.runs) + " \xB7 " + number(counts.completed, lang) + " " + c.finished : "\u2014";
      field("activity-" + source, summary2, data.server_time, !connected, lang);
    }
    const inFlight = (a?.api.inFlight ?? 0) + (a?.harness.activeRuns ?? 0);
    document.body.classList.toggle("pipeline-working", connected && inFlight > 0);
    text("total-tokens-badge", numeric(s?.totals?.total_tokens) ? number(s.totals.total_tokens, lang) : "\u2014");
  }
  function engineLabel(engine, lang, connected, feedAt) {
    const state = (value) => value === "ready" ? copy[lang].ready : value === "standby" ? copy[lang].standby : copy[lang].unknown;
    const last = engine.lastReadiness ?? (!connected && engine.status !== "unknown" ? { status: engine.status, observedAt: engine.readinessObservedAt ?? feedAt } : void 0);
    const onDemand = connected && engine.switchable && engine.status === "unknown";
    const label = onDemand && engine.load === "available" ? lang === "it" ? "Su richiesta" : "On demand" : onDemand && engine.load === "busy" ? lang === "it" ? "Risorsa occupata" : "Resource busy" : void 0;
    if (last) return (label ?? copy[lang].unknown) + " \xB7 " + copy[lang].last + ": " + state(last.status) + " \xB7 " + stamp(last.observedAt, lang);
    if (label) return label;
    return state(engine.status);
  }
  function engineButtons(id, group, lang, connected, controls) {
    const row = byId(id);
    if (!row) return;
    const previous = new Map([...row.querySelectorAll("button")].map((b) => [b.dataset.providerId, b]));
    const busy = [...group.keys()].some((e) => controls.pending.has(e.id));
    const buttons = [];
    for (const [engine, labels] of group) {
      let button = previous.get(engine.id);
      if (!button) {
        button = document.createElement("button");
        button.type = "button";
        button.className = "switch-btn";
        button.dataset.providerId = engine.id;
        const pip = document.createElement("span"), info = document.createElement("span");
        const title2 = document.createElement("span"), description = document.createElement("span");
        pip.className = "btn-pip";
        info.className = "btn-info";
        title2.className = "btn-title";
        description.className = "btn-desc";
        info.append(title2, description);
        button.append(pip, info);
      }
      const ready = connected && engine.status === "ready";
      const pending = controls.pending.has(engine.id);
      button.disabled = !connected || busy;
      button.classList.toggle("is-locked", !controls.unlocked);
      button.classList.toggle("active", ready);
      button.classList.toggle("loading", pending);
      button.setAttribute("aria-busy", String(pending));
      button.onclick = () => controls.select(engine.id);
      const status = pending ? lang === "it" ? "Cambio in corso" : "Switching" : connected ? engineLabel(engine, lang, true) : copy[lang].offline;
      const names = labels.map((label) => label.split(" \xB7 ")[0]);
      const title = (new Set(names).size === labels.length ? names : labels).join(" / ");
      const detail = labels.length === 1 ? labels[0].split(" \xB7 ").slice(1).join(" \xB7 ") : labels.length + (lang === "it" ? " varianti" : " variants");
      button.querySelector(".btn-title").textContent = (controls.unlocked ? "\u26A1 " : "\u{1F512} ") + title;
      button.querySelector(".btn-desc").textContent = [detail, status].filter(Boolean).join(" \xB7 ");
      buttons.push(button);
    }
    if (row.children.length !== buttons.length || buttons.some((button, i) => row.children[i] !== button)) {
      row.replaceChildren(...buttons);
    }
  }
  function routes(data, lang, connected, controls) {
    const engines = new Map(data.engines?.map((e) => [e.id, e]));
    const cuda = /* @__PURE__ */ new Map(), strix = /* @__PURE__ */ new Map();
    const added = /* @__PURE__ */ new Set();
    const links = [];
    for (const model of data.models ?? []) {
      const provider = engines.get(model.providerId);
      if (!model.enabled || model.archived || !provider) continue;
      const group = model.nodeIds.includes("aireward") ? cuda : model.nodeIds.some((id) => id === "strix01" || id === "strix02") ? strix : void 0;
      if (!group) continue;
      const query = new URLSearchParams({ view: "control", provider: model.providerId, model: model.model });
      const href = "/control#" + query;
      if (added.has(href)) continue;
      added.add(href);
      if (provider.switchable) {
        const labels = group.get(provider) ?? [];
        labels.push(model.label);
        group.set(provider, labels);
      }
      if (group !== cuda) continue;
      const a = document.createElement("a"), label = document.createElement("span"), state = document.createElement("small");
      a.href = href;
      label.textContent = model.label;
      state.textContent = engineLabel(provider, lang, connected, data.server_time);
      a.append(label, state);
      links.push(a);
    }
    if (controls) {
      engineButtons("strix-engine-switches", strix, lang, connected, controls);
      engineButtons("cuda-engine-switches", cuda, lang, connected, controls);
    }
    const list = byId("cuda-model-routes");
    if (!list) return;
    const signature = JSON.stringify(links.map((a) => [a.getAttribute("href"), a.textContent]));
    if (signature !== list.dataset.routes) {
      list.replaceChildren(...links);
      list.dataset.routes = signature;
    }
  }
  function readings(data, lang, connected, dial, bar, controls) {
    nodes(data, lang, connected, dial, bar);
    inference(data, lang, connected);
    routes(data, lang, connected, controls);
    const engines = data.engines ?? [];
    const active = engines.filter((e) => e.status === "ready").map((e) => e.label).join(" + ");
    const historical = engines.filter((e) => e.status === "unknown" && e.lastReadiness?.status === "ready").map((e) => e.label + " \xB7 " + stamp(e.lastReadiness.observedAt, lang)).join(" + ");
    const current = active || (engines.every((e) => e.status === "standby") && engines.length ? copy[lang].standby : copy[lang].unknown);
    const lastActive = engines.filter((e) => e.status === "ready").map((e) => e.label + " \xB7 " + stamp(e.readinessObservedAt ?? data.server_time, lang)).join(" + ");
    const last = connected ? historical : [lastActive, historical].filter(Boolean).join(" + ");
    const summary = (connected ? current : copy[lang].unknown) + (last ? " \xB7 " + copy[lang].last + ": " + last : "");
    text("active-model-title", engines.length ? summary : "\u2014");
    text("cfs-active-summary", connected ? current : copy[lang].offline);
    text("feed-status", (connected ? "Online" : copy[lang].offline) + (data.server_time ? " \xB7 " + stamp(data.server_time, lang) : ""));
  }
  function dailyBreakdown(totals) {
    const [deepseek, qwen, glm] = ["deepseek", "qwen", "glm"].map((k) => totals[k] ?? 0);
    return [deepseek, qwen, glm, totals.other ?? Math.max(0, (totals.total ?? 0) - deepseek - qwen - glm)];
  }
  return __toCommonJS(classic_hud_exports);
})();
