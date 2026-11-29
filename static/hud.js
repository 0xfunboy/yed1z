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
    readings: () => readings
  });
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
    let online = 0;
    for (const [prefix, id] of nodeIds) {
      const n = data.upstreamTelemetry?.find((n2) => n2.nodeId === id);
      const live = connected && n?.status === "online";
      if (live) online++;
      const fan = prefix === "aireward" && numeric(n?.gpuFanPercent) ? "gpuFanPercent" : "fanRpm";
      const estimate = prefix !== "aireward" ? n?.fanEstimate : void 0;
      const useEstimate = estimate && (!numeric(n?.fanRpm) || Date.parse(estimate.observedAt) > Date.parse(n?.metricObservedAt?.fanRpm ?? n?.observedAt ?? ""));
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
    if (last) return copy[lang].unknown + " \xB7 " + copy[lang].last + ": " + state(last.status) + " \xB7 " + stamp(last.observedAt, lang);
    return state(engine.status);
  }
  function routes(data, lang, connected) {
    const list = byId("cuda-model-routes");
    if (!list) return;
    const engines = new Map(data.engines?.map((e) => [e.id, e]));
    const added = /* @__PURE__ */ new Set();
    const links = [];
    for (const model of data.models ?? []) {
      const provider = engines.get(model.providerId);
      if (!model.enabled || !model.nodeIds.includes("aireward") || !provider) continue;
      const query = new URLSearchParams({ view: "control", provider: model.providerId, model: model.model });
      const href = "/control#" + query;
      if (added.has(href)) continue;
      added.add(href);
      const a = document.createElement("a"), label = document.createElement("span"), state = document.createElement("small");
      a.href = href;
      label.textContent = model.label;
      state.textContent = engineLabel(provider, lang, connected, data.server_time);
      a.append(label, state);
      links.push(a);
    }
    const signature = JSON.stringify(links.map((a) => [a.getAttribute("href"), a.textContent]));
    if (signature !== list.dataset.routes) {
      list.replaceChildren(...links);
      list.dataset.routes = signature;
    }
  }
  function readings(data, lang, connected, dial, bar) {
    nodes(data, lang, connected, dial, bar);
    inference(data, lang, connected);
    routes(data, lang, connected);
    const engines = data.engines ?? [];
    const active = engines.filter((e) => e.status === "ready").map((e) => e.label).join(" + ");
    const historical = engines.filter((e) => e.status === "unknown" && e.lastReadiness?.status === "ready").map((e) => e.label + " \xB7 " + stamp(e.lastReadiness.observedAt, lang)).join(" + ");
    const current = active || (engines.every((e) => e.status === "standby") && engines.length ? copy[lang].standby : copy[lang].unknown);
    const lastActive = engines.filter((e) => e.status === "ready").map((e) => e.label + " \xB7 " + stamp(e.readinessObservedAt ?? data.server_time, lang)).join(" + ");
    const last = connected ? historical : [lastActive, historical].filter(Boolean).join(" + ");
    const summary = (connected ? current : copy[lang].unknown) + (last ? " \xB7 " + copy[lang].last + ": " + last : "");
    text("active-model-title", engines.length ? summary : "\u2014");
    text("feed-status", (connected ? "Online" : copy[lang].offline) + (data.server_time ? " \xB7 " + stamp(data.server_time, lang) : ""));
  }
  function dailyBreakdown(totals) {
    const [deepseek, qwen, glm] = ["deepseek", "qwen", "glm"].map((k) => totals[k] ?? 0);
    return [deepseek, qwen, glm, totals.other ?? Math.max(0, (totals.total ?? 0) - deepseek - qwen - glm)];
  }
  return __toCommonJS(classic_hud_exports);
})();
