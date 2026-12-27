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
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __export = (target2, all) => {
  for (var name in all)
    __defProp(target2, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key2 of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key2) && key2 !== except)
        __defProp(to, key2, { get: () => from[key2], enumerable: !(desc = __getOwnPropDesc(from, key2)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target2) => (target2 = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target2, "default", { value: mod, enumerable: true }) : target2,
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
    return numeric(await (0, import_promises19.readFile)(file, "utf8"), divisor);
  } catch {
    return;
  }
}
async function dirs(root) {
  try {
    return await (0, import_promises19.readdir)(root);
  } catch {
    return [];
  }
}
async function cpuCounters() {
  try {
    const fields2 = (await (0, import_promises19.readFile)("/proc/stat", "utf8")).split("\n")[0].trim().split(/\s+/).slice(1).map(Number);
    if (fields2.length < 8 || fields2.some((n) => !Number.isFinite(n))) return;
    return { total: fields2.slice(0, 8).reduce((a, b) => a + b, 0), idle: fields2[3] + fields2[4] };
  } catch {
    return;
  }
}
async function gpuSysfs(drmRoot = "/sys/class/drm") {
  const result2 = [];
  for (const name of (await dirs(drmRoot)).filter((name2) => /^card\d+$/.test(name2)).slice(0, 16)) {
    const root = (0, import_node_path16.join)(drmRoot, name, "device");
    let vendor = "";
    try {
      vendor = (await (0, import_promises19.readFile)((0, import_node_path16.join)(root, "vendor"), "utf8")).trim();
    } catch {
      continue;
    }
    if (vendor !== "0x1002") continue;
    const sensors = await dirs((0, import_node_path16.join)(root, "hwmon"));
    const hwmon = sensors[0] ? (0, import_node_path16.join)(root, "hwmon", sensors[0]) : void 0;
    const [utilization, memoryUsedBytes, memoryTotalBytes, temperatureC, powerWatts] = await Promise.all([
      value((0, import_node_path16.join)(root, "gpu_busy_percent")),
      value((0, import_node_path16.join)(root, "mem_info_vram_used")),
      value((0, import_node_path16.join)(root, "mem_info_vram_total")),
      hwmon ? value((0, import_node_path16.join)(hwmon, "temp1_input"), 1e3) : void 0,
      hwmon ? value((0, import_node_path16.join)(hwmon, "power1_average"), 1e6) : void 0
    ]);
    let clockMHz;
    if (hwmon) {
      for (const label of (await dirs(hwmon)).filter((f) => /^freq\d+_label$/.test(f))) {
        if ((await (0, import_promises19.readFile)((0, import_node_path16.join)(hwmon, label), "utf8").catch(() => "")).trim().toLowerCase() === "sclk")
          clockMHz = await value((0, import_node_path16.join)(hwmon, label.replace("_label", "_input")), 1e6);
        if (clockMHz !== void 0) break;
      }
    }
    if (clockMHz === void 0) {
      const table = await (0, import_promises19.readFile)((0, import_node_path16.join)(root, "pp_dpm_sclk"), "utf8").catch(() => "");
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
    const root = (0, import_node_path16.join)(hwmonRoot, directory);
    const sensor = (await (0, import_promises19.readFile)((0, import_node_path16.join)(root, "name"), "utf8").catch(() => "")).trim();
    if (!sensor) continue;
    const files = await dirs(root);
    if (sensor === "nvme" || ["coretemp", "k10temp", "zenpower", "cpu_thermal"].includes(sensor)) {
      for (const input of files.filter((f) => /^temp\d+_input$/.test(f)).slice(0, 32)) {
        if (sensor === "nvme") {
          const label = await (0, import_promises19.readFile)((0, import_node_path16.join)(root, input.replace("_input", "_label")), "utf8").catch(() => "");
          if (label.trim().toLowerCase() !== "composite") continue;
        }
        const c = await value((0, import_node_path16.join)(root, input), 1e3);
        if (c === void 0 || c > 150) continue;
        if (sensor === "nvme") nvmeCompositeC = Math.max(nvmeCompositeC ?? c, c);
        else cpuTempC = Math.max(cpuTempC ?? c, c);
      }
    }
    if (fanRpm === void 0 && !["amdgpu", "nouveau", "nvidia", "nvme"].includes(sensor)) {
      for (const input of files.filter((f) => /^fan\d+_input$/.test(f)).sort()) {
        const rpm = await value((0, import_node_path16.join)(root, input));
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
    const [name, ...fields2] = row;
    const values = fields2.map((x) => numeric(x));
    const keys = ["utilization", "temperatureC", "memoryUsedBytes", "memoryTotalBytes", "powerWatts", "clockMHz", "fanPercent"];
    const gpu = { name: name.slice(0, 180), vendor: "nvidia" };
    keys.forEach((key2, i) => {
      if (values[i] !== void 0) gpu[key2] = values[i] * (key2.startsWith("memory") ? 1024 ** 2 : 1);
    });
    return [gpu];
  });
}
async function network() {
  const addresses = (0, import_node_os7.networkInterfaces)();
  const names = (await dirs("/sys/class/net")).filter((name) => name !== "lo" && /^[A-Za-z0-9_.:@-]{1,64}$/.test(name)).slice(0, 128);
  return await Promise.all(names.map(async (name) => {
    const root = (0, import_node_path16.join)("/sys/class/net", name), result2 = { name };
    const observedAddresses = [...new Set((addresses[name] ?? []).map((row) => row.cidr ?? row.address).filter(Boolean))];
    if (observedAddresses.length) result2.addresses = observedAddresses.slice(0, 32);
    let state = "";
    try {
      state = (await (0, import_promises19.readFile)((0, import_node_path16.join)(root, "operstate"), "utf8")).trim();
    } catch {
    }
    if (state === "up") result2.up = true;
    else if (["down", "notpresent", "lowerlayerdown", "dormant"].includes(state)) result2.up = false;
    else {
      const carrier = await value((0, import_node_path16.join)(root, "carrier"));
      if (carrier === 0 || carrier === 1) result2.up = carrier === 1;
    }
    try {
      const mac = (await (0, import_promises19.readFile)((0, import_node_path16.join)(root, "address"), "utf8")).trim();
      if (/^(?:[a-f0-9]{2}:){5}[a-f0-9]{2}$/i.test(mac)) result2.mac = mac;
    } catch {
    }
    const [speed, rx, tx, rxErrors, txErrors] = await Promise.all([
      value((0, import_node_path16.join)(root, "speed")),
      value((0, import_node_path16.join)(root, "statistics", "rx_bytes")),
      value((0, import_node_path16.join)(root, "statistics", "tx_bytes")),
      value((0, import_node_path16.join)(root, "statistics", "rx_errors")),
      value((0, import_node_path16.join)(root, "statistics", "tx_errors"))
    ]);
    if (speed !== void 0) result2.speedMbps = speed;
    for (const [key2, n] of [["rxBytes", rx], ["txBytes", tx], ["rxErrors", rxErrors], ["txErrors", txErrors]]) {
      if (n !== void 0 && Number.isSafeInteger(n)) result2[key2] = n;
    }
    return result2;
  }));
}
async function collectLocalTelemetry(signal) {
  signal?.throwIfAborted();
  const totalBytes = (0, import_node_os7.totalmem)(), freeBytes = (0, import_node_os7.freemem)();
  const result2 = { schema: "yed1z.telemetry.v1", hostname: (0, import_node_os7.hostname)(), observedAt: (/* @__PURE__ */ new Date()).toISOString(), cpu: {}, memory: { totalBytes, usedBytes: Math.max(0, totalBytes - freeBytes) }, gpus: [], errors: [] };
  try {
    const info = await (0, import_promises19.readFile)("/proc/meminfo", "utf8");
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
    const info = await (0, import_promises19.statfs)("/");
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
var import_promises19, import_node_os7, import_node_path16, import_node_child_process4, import_node_util4, exec2, numeric;
var init_local_telemetry = __esm({
  "src/adapters/local-telemetry.ts"() {
    "use strict";
    import_promises19 = require("node:fs/promises");
    import_node_os7 = require("node:os");
    import_node_path16 = require("node:path");
    import_node_child_process4 = require("node:child_process");
    import_node_util4 = require("node:util");
    exec2 = (0, import_node_util4.promisify)(import_node_child_process4.execFile);
    numeric = (value2, divisor = 1) => {
      const n = Number(value2.trim());
      return value2.trim() && Number.isFinite(n) && n >= 0 ? n / divisor : void 0;
    };
  }
});

// node_modules/pend/index.js
var require_pend = __commonJS({
  "node_modules/pend/index.js"(exports2, module2) {
    module2.exports = Pend;
    function Pend() {
      this.pending = 0;
      this.max = Infinity;
      this.listeners = [];
      this.waiting = [];
      this.error = null;
    }
    Pend.prototype.go = function(fn) {
      if (this.pending < this.max) {
        pendGo(this, fn);
      } else {
        this.waiting.push(fn);
      }
    };
    Pend.prototype.wait = function(cb) {
      if (this.pending === 0) {
        cb(this.error);
      } else {
        this.listeners.push(cb);
      }
    };
    Pend.prototype.hold = function() {
      return pendHold(this);
    };
    function pendHold(self) {
      self.pending += 1;
      var called = false;
      return onCb;
      function onCb(err) {
        if (called) throw new Error("callback called twice");
        called = true;
        self.error = self.error || err;
        self.pending -= 1;
        if (self.waiting.length > 0 && self.pending < self.max) {
          pendGo(self, self.waiting.shift());
        } else if (self.pending === 0) {
          var listeners = self.listeners;
          self.listeners = [];
          listeners.forEach(cbListener);
        }
      }
      function cbListener(listener) {
        listener(self.error);
      }
    }
    function pendGo(self, fn) {
      fn(pendHold(self));
    }
  }
});

// node_modules/yauzl/fd-slicer.js
var require_fd_slicer = __commonJS({
  "node_modules/yauzl/fd-slicer.js"(exports2) {
    var fs2 = require("fs");
    var util = require("util");
    var stream = require("stream");
    var Readable2 = stream.Readable;
    var PassThrough = stream.PassThrough;
    var Pend = require_pend();
    var EventEmitter = require("events").EventEmitter;
    exports2.BufferSlicer = BufferSlicer;
    exports2.FdSlicer = FdSlicer;
    util.inherits(FdSlicer, EventEmitter);
    function FdSlicer(fd) {
      EventEmitter.call(this);
      this.fd = fd;
      this.pend = new Pend();
      this.pend.max = 1;
      this.refCount = 0;
    }
    FdSlicer.prototype.read = function(buffer2, offset, length, position2, callback) {
      var self = this;
      self.pend.go(function(cb) {
        fs2.read(self.fd, buffer2, offset, length, position2, function(err, bytesRead, buffer3) {
          cb();
          callback(err, bytesRead, buffer3);
        });
      });
    };
    FdSlicer.prototype.createReadStream = function(options2) {
      return new ReadStream(this, options2);
    };
    FdSlicer.prototype.ref = function() {
      this.refCount += 1;
    };
    FdSlicer.prototype.unref = function() {
      var self = this;
      self.refCount -= 1;
      if (self.refCount < 0) throw new Error("invalid unref");
      if (self.refCount > 0) return;
      fs2.close(self.fd, onCloseDone);
      function onCloseDone(err) {
        if (err) {
          self.emit("error", err);
        } else {
          self.emit("close");
        }
      }
    };
    util.inherits(ReadStream, Readable2);
    function ReadStream(context, options2) {
      options2 = options2 || {};
      Readable2.call(this, options2);
      this.context = context;
      this.context.ref();
      this.start = options2.start || 0;
      this.endOffset = options2.end;
      this.pos = this.start;
    }
    ReadStream.prototype._read = function(n) {
      var self = this;
      var toRead = Math.min(self._readableState.highWaterMark, n);
      if (self.endOffset != null) {
        toRead = Math.min(toRead, self.endOffset - self.pos);
      }
      if (toRead <= 0) {
        self.push(null);
        this._cleanup();
        return;
      }
      self.context.pend.go(function(cb) {
        var buffer2 = Buffer.allocUnsafe(toRead);
        fs2.read(self.context.fd, buffer2, 0, toRead, self.pos, function(err, bytesRead) {
          if (err) {
            self.destroy(err);
          } else if (bytesRead === 0) {
            self.push(null);
            self._cleanup();
          } else {
            self.pos += bytesRead;
            self.push(buffer2.slice(0, bytesRead));
          }
          cb();
        });
      });
    };
    ReadStream.prototype._destroy = function(err, cb) {
      this._cleanup();
      cb(err);
    };
    ReadStream.prototype._cleanup = function() {
      if (this.context != null) {
        this.context.unref();
        this.context = null;
      }
    };
    util.inherits(BufferSlicer, EventEmitter);
    function BufferSlicer(buffer2) {
      EventEmitter.call(this);
      this.refCount = 0;
      this.buffer = buffer2;
    }
    BufferSlicer.prototype.read = function(buffer2, offset, length, position2, callback) {
      if (!(0 <= offset && offset <= buffer2.length)) throw new RangeError("offset outside buffer: 0 <= " + offset + " <= " + buffer2.length);
      if (position2 < 0) throw new RangeError("position is negative: " + position2);
      if (offset + length > buffer2.length) {
        length = buffer2.length - offset;
      }
      if (position2 + length > this.buffer.length) {
        length = this.buffer.length - position2;
      }
      if (length <= 0) {
        setImmediate(function() {
          callback(null, 0);
        });
        return;
      }
      this.buffer.copy(buffer2, offset, position2, position2 + length);
      setImmediate(function() {
        callback(null, length);
      });
    };
    BufferSlicer.prototype.createReadStream = function(options2) {
      options2 = options2 || {};
      var readStream = new PassThrough(options2);
      readStream.start = options2.start || 0;
      readStream.endOffset = options2.end;
      readStream.pos = readStream.endOffset || this.buffer.length;
      var entireSlice = this.buffer.slice(readStream.start, readStream.pos);
      var maxChunkSize = 65536;
      var offset = 0;
      while (true) {
        var nextOffset = offset + maxChunkSize;
        if (nextOffset >= entireSlice.length) {
          if (offset < entireSlice.length) {
            readStream.write(entireSlice.slice(offset, entireSlice.length));
          }
          break;
        }
        readStream.write(entireSlice.slice(offset, nextOffset));
        offset = nextOffset;
      }
      readStream.end();
      return readStream;
    };
    BufferSlicer.prototype.ref = function() {
      this.refCount += 1;
    };
    BufferSlicer.prototype.unref = function() {
      this.refCount -= 1;
      if (this.refCount < 0) {
        throw new Error("invalid unref");
      }
    };
  }
});

// node_modules/yauzl/crc32.js
var require_crc32 = __commonJS({
  "node_modules/yauzl/crc32.js"(exports2, module2) {
    var CRC_TABLE = new Int32Array([
      0,
      1996959894,
      3993919788,
      2567524794,
      124634137,
      1886057615,
      3915621685,
      2657392035,
      249268274,
      2044508324,
      3772115230,
      2547177864,
      162941995,
      2125561021,
      3887607047,
      2428444049,
      498536548,
      1789927666,
      4089016648,
      2227061214,
      450548861,
      1843258603,
      4107580753,
      2211677639,
      325883990,
      1684777152,
      4251122042,
      2321926636,
      335633487,
      1661365465,
      4195302755,
      2366115317,
      997073096,
      1281953886,
      3579855332,
      2724688242,
      1006888145,
      1258607687,
      3524101629,
      2768942443,
      901097722,
      1119000684,
      3686517206,
      2898065728,
      853044451,
      1172266101,
      3705015759,
      2882616665,
      651767980,
      1373503546,
      3369554304,
      3218104598,
      565507253,
      1454621731,
      3485111705,
      3099436303,
      671266974,
      1594198024,
      3322730930,
      2970347812,
      795835527,
      1483230225,
      3244367275,
      3060149565,
      1994146192,
      31158534,
      2563907772,
      4023717930,
      1907459465,
      112637215,
      2680153253,
      3904427059,
      2013776290,
      251722036,
      2517215374,
      3775830040,
      2137656763,
      141376813,
      2439277719,
      3865271297,
      1802195444,
      476864866,
      2238001368,
      4066508878,
      1812370925,
      453092731,
      2181625025,
      4111451223,
      1706088902,
      314042704,
      2344532202,
      4240017532,
      1658658271,
      366619977,
      2362670323,
      4224994405,
      1303535960,
      984961486,
      2747007092,
      3569037538,
      1256170817,
      1037604311,
      2765210733,
      3554079995,
      1131014506,
      879679996,
      2909243462,
      3663771856,
      1141124467,
      855842277,
      2852801631,
      3708648649,
      1342533948,
      654459306,
      3188396048,
      3373015174,
      1466479909,
      544179635,
      3110523913,
      3462522015,
      1591671054,
      702138776,
      2966460450,
      3352799412,
      1504918807,
      783551873,
      3082640443,
      3233442989,
      3988292384,
      2596254646,
      62317068,
      1957810842,
      3939845945,
      2647816111,
      81470997,
      1943803523,
      3814918930,
      2489596804,
      225274430,
      2053790376,
      3826175755,
      2466906013,
      167816743,
      2097651377,
      4027552580,
      2265490386,
      503444072,
      1762050814,
      4150417245,
      2154129355,
      426522225,
      1852507879,
      4275313526,
      2312317920,
      282753626,
      1742555852,
      4189708143,
      2394877945,
      397917763,
      1622183637,
      3604390888,
      2714866558,
      953729732,
      1340076626,
      3518719985,
      2797360999,
      1068828381,
      1219638859,
      3624741850,
      2936675148,
      906185462,
      1090812512,
      3747672003,
      2825379669,
      829329135,
      1181335161,
      3412177804,
      3160834842,
      628085408,
      1382605366,
      3423369109,
      3138078467,
      570562233,
      1426400815,
      3317316542,
      2998733608,
      733239954,
      1555261956,
      3268935591,
      3050360625,
      752459403,
      1541320221,
      2607071920,
      3965973030,
      1969922972,
      40735498,
      2617837225,
      3943577151,
      1913087877,
      83908371,
      2512341634,
      3803740692,
      2075208622,
      213261112,
      2463272603,
      3855990285,
      2094854071,
      198958881,
      2262029012,
      4057260610,
      1759359992,
      534414190,
      2176718541,
      4139329115,
      1873836001,
      414664567,
      2282248934,
      4279200368,
      1711684554,
      285281116,
      2405801727,
      4167216745,
      1634467795,
      376229701,
      2685067896,
      3608007406,
      1308918612,
      956543938,
      2808555105,
      3495958263,
      1231636301,
      1047427035,
      2932959818,
      3654703836,
      1088359270,
      936918e3,
      2847714899,
      3736837829,
      1202900863,
      817233897,
      3183342108,
      3401237130,
      1404277552,
      615818150,
      3134207493,
      3453421203,
      1423857449,
      601450431,
      3009837614,
      3294710456,
      1567103746,
      711928724,
      3020668471,
      3272380065,
      1510334235,
      755167117
    ]);
    function crc32(buf) {
      let crc = -1;
      for (let x of buf) {
        crc = CRC_TABLE[(crc ^ x) & 255] ^ crc >>> 8;
      }
      return (crc ^ -1) >>> 0;
    }
    module2.exports = crc32;
  }
});

// node_modules/yauzl/index.js
var require_yauzl = __commonJS({
  "node_modules/yauzl/index.js"(exports2) {
    var fs2 = require("fs");
    var zlib = require("zlib");
    var fd_slicer = require_fd_slicer();
    var util = require("util");
    var EventEmitter = require("events").EventEmitter;
    var Transform = require("stream").Transform;
    var PassThrough = require("stream").PassThrough;
    var Writable = require("stream").Writable;
    var crc32 = typeof zlib.crc32 === "function" ? zlib.crc32 : require_crc32();
    exports2.open = open12;
    exports2.fromFd = fromFd;
    exports2.fromBuffer = fromBuffer;
    exports2.fromRandomAccessReader = fromRandomAccessReader;
    exports2.openPromise = openPromise;
    exports2.fromFdPromise = fromFdPromise;
    exports2.fromBufferPromise = fromBufferPromise2;
    exports2.fromRandomAccessReaderPromise = fromRandomAccessReaderPromise;
    exports2.dosDateTimeToDate = dosDateTimeToDate;
    exports2.getFileNameLowLevel = getFileNameLowLevel;
    exports2.validateFileName = validateFileName;
    exports2.parseExtraFields = parseExtraFields;
    exports2.ZipFile = ZipFile;
    exports2.Entry = Entry;
    exports2.LocalFileHeader = LocalFileHeader;
    exports2.RandomAccessReader = RandomAccessReader;
    function openPromise(path34, options2) {
      return new Promise((resolve, reject) => {
        open12(path34, { ...options2, lazyEntries: true }, function(err, zipfile) {
          if (err) return reject(err);
          resolve(zipfile);
        });
      });
    }
    function fromFdPromise(fd, options2) {
      return new Promise((resolve, reject) => {
        fromFd(fd, { ...options2, lazyEntries: true }, function(err, zipfile) {
          if (err) return reject(err);
          resolve(zipfile);
        });
      });
    }
    function fromBufferPromise2(buffer2, options2) {
      return new Promise((resolve, reject) => {
        fromBuffer(buffer2, { ...options2, lazyEntries: true }, function(err, zipfile) {
          if (err) return reject(err);
          resolve(zipfile);
        });
      });
    }
    function fromRandomAccessReaderPromise(reader, totalSize, options2) {
      return new Promise((resolve, reject) => {
        fromRandomAccessReader(reader, totalSize, { ...options2, lazyEntries: true }, function(err, zipfile) {
          if (err) return reject(err);
          resolve(zipfile);
        });
      });
    }
    function open12(path34, options2, callback) {
      if (typeof options2 === "function") {
        callback = options2;
        options2 = null;
      }
      if (options2 == null) options2 = {};
      if (options2.autoClose == null) options2.autoClose = true;
      if (options2.lazyEntries == null) options2.lazyEntries = false;
      if (options2.decodeStrings == null) options2.decodeStrings = true;
      if (options2.validateEntrySizes == null) options2.validateEntrySizes = true;
      if (options2.strictFileNames == null) options2.strictFileNames = false;
      if (callback == null) callback = defaultCallback;
      fs2.open(path34, "r", function(err, fd) {
        if (err) return callback(err);
        fromFd(fd, options2, function(err2, zipfile) {
          if (err2) fs2.close(fd, defaultCallback);
          callback(err2, zipfile);
        });
      });
    }
    function fromFd(fd, options2, callback) {
      if (typeof options2 === "function") {
        callback = options2;
        options2 = null;
      }
      if (options2 == null) options2 = {};
      if (options2.autoClose == null) options2.autoClose = false;
      if (options2.lazyEntries == null) options2.lazyEntries = false;
      if (options2.decodeStrings == null) options2.decodeStrings = true;
      if (options2.validateEntrySizes == null) options2.validateEntrySizes = true;
      if (options2.strictFileNames == null) options2.strictFileNames = false;
      if (callback == null) callback = defaultCallback;
      fs2.fstat(fd, function(err, stats) {
        if (err) return callback(err);
        var reader = new fd_slicer.FdSlicer(fd);
        fromRandomAccessReader(reader, stats.size, options2, callback);
      });
    }
    function fromBuffer(buffer2, options2, callback) {
      if (typeof options2 === "function") {
        callback = options2;
        options2 = null;
      }
      if (options2 == null) options2 = {};
      options2.autoClose = false;
      if (options2.lazyEntries == null) options2.lazyEntries = false;
      if (options2.decodeStrings == null) options2.decodeStrings = true;
      if (options2.validateEntrySizes == null) options2.validateEntrySizes = true;
      if (options2.strictFileNames == null) options2.strictFileNames = false;
      var reader = new fd_slicer.BufferSlicer(buffer2);
      fromRandomAccessReader(reader, buffer2.length, options2, callback);
    }
    function fromRandomAccessReader(reader, totalSize, options2, callback) {
      if (typeof options2 === "function") {
        callback = options2;
        options2 = null;
      }
      if (options2 == null) options2 = {};
      if (options2.autoClose == null) options2.autoClose = true;
      if (options2.lazyEntries == null) options2.lazyEntries = false;
      if (options2.decodeStrings == null) options2.decodeStrings = true;
      var decodeStrings = !!options2.decodeStrings;
      if (options2.validateEntrySizes == null) options2.validateEntrySizes = true;
      if (options2.strictFileNames == null) options2.strictFileNames = false;
      if (callback == null) callback = defaultCallback;
      if (typeof totalSize !== "number") throw new Error("expected totalSize parameter to be a number");
      if (totalSize > Number.MAX_SAFE_INTEGER) {
        throw new Error("zip file too large. only file sizes up to 2^52 are supported due to JavaScript's Number type being an IEEE 754 double.");
      }
      reader.ref();
      var eocdrWithoutCommentSize = 22;
      var zip64EocdlSize = 20;
      var maxCommentSize = 65535;
      var bufferSize = Math.min(zip64EocdlSize + eocdrWithoutCommentSize + maxCommentSize, totalSize);
      var buffer2 = newBuffer(bufferSize);
      var bufferReadStart = totalSize - buffer2.length;
      readAndAssertNoEof(reader, buffer2, 0, bufferSize, bufferReadStart, function(err) {
        if (err) return callback(err);
        for (var i = bufferSize - eocdrWithoutCommentSize; i >= 0; i -= 1) {
          if (buffer2.readUInt32LE(i) !== 101010256) continue;
          var eocdrBuffer = buffer2.subarray(i);
          var diskNumber = eocdrBuffer.readUInt16LE(4);
          var entryCount = eocdrBuffer.readUInt16LE(10);
          var centralDirectoryOffset = eocdrBuffer.readUInt32LE(16);
          var commentLength = eocdrBuffer.readUInt16LE(20);
          var expectedCommentLength = eocdrBuffer.length - eocdrWithoutCommentSize;
          if (commentLength !== expectedCommentLength) {
            return callback(new Error("Invalid comment length. Expected: " + expectedCommentLength + ". Found: " + commentLength + ". Are there extra bytes at the end of the file? Or is the end of central dir signature `PK\u263A\u263B` in the comment?"));
          }
          var comment = decodeStrings ? decodeBuffer(eocdrBuffer.subarray(22), false) : eocdrBuffer.subarray(22);
          if (i - zip64EocdlSize >= 0 && buffer2.readUInt32LE(i - zip64EocdlSize) === 117853008) {
            var zip64EocdlBuffer = buffer2.subarray(i - zip64EocdlSize, i - zip64EocdlSize + zip64EocdlSize);
            var zip64EocdrOffset = readUInt64LE(zip64EocdlBuffer, 8);
            var zip64EocdrBuffer = newBuffer(56);
            return readAndAssertNoEof(reader, zip64EocdrBuffer, 0, zip64EocdrBuffer.length, zip64EocdrOffset, function(err2) {
              if (err2) return callback(err2);
              if (zip64EocdrBuffer.readUInt32LE(0) !== 101075792) {
                return callback(new Error("invalid zip64 end of central directory record signature"));
              }
              diskNumber = zip64EocdrBuffer.readUInt32LE(16);
              if (diskNumber !== 0) {
                return callback(new Error("multi-disk zip files are not supported: found disk number: " + diskNumber));
              }
              entryCount = readUInt64LE(zip64EocdrBuffer, 32);
              centralDirectoryOffset = readUInt64LE(zip64EocdrBuffer, 48);
              return callback(null, new ZipFile(reader, centralDirectoryOffset, totalSize, entryCount, comment, options2.autoClose, options2.lazyEntries, decodeStrings, options2.validateEntrySizes, options2.strictFileNames));
            });
          }
          if (diskNumber !== 0) {
            return callback(new Error("multi-disk zip files are not supported: found disk number: " + diskNumber));
          }
          return callback(null, new ZipFile(reader, centralDirectoryOffset, totalSize, entryCount, comment, options2.autoClose, options2.lazyEntries, decodeStrings, options2.validateEntrySizes, options2.strictFileNames));
        }
        callback(new Error("End of central directory record signature not found. Either not a zip file, or file is truncated."));
      });
    }
    util.inherits(ZipFile, EventEmitter);
    function ZipFile(reader, centralDirectoryOffset, fileSize, entryCount, comment, autoClose, lazyEntries, decodeStrings, validateEntrySizes, strictFileNames) {
      var self = this;
      EventEmitter.call(self);
      self.reader = reader;
      self.reader.on("error", function(err) {
        emitError(self, err);
      });
      self.reader.once("close", function() {
        self.emit("close");
      });
      self.readEntryCursor = centralDirectoryOffset;
      self.fileSize = fileSize;
      self.entryCount = entryCount;
      self.comment = comment;
      self.entriesRead = 0;
      self.autoClose = !!autoClose;
      self.lazyEntries = !!lazyEntries;
      self.decodeStrings = !!decodeStrings;
      self.validateEntrySizes = !!validateEntrySizes;
      self.strictFileNames = !!strictFileNames;
      self.isOpen = true;
      self.emittedError = false;
      self.hasEachEntryBeenCalled = false;
      if (!self.lazyEntries) self._readEntry();
    }
    ZipFile.prototype.close = function() {
      if (!this.isOpen) return;
      this.isOpen = false;
      this.reader.unref();
    };
    function emitErrorAndAutoClose(self, err) {
      if (self.autoClose) self.close();
      emitError(self, err);
    }
    function emitError(self, err) {
      if (self.emittedError) return;
      self.emittedError = true;
      self.emit("error", err);
    }
    ZipFile.prototype.readEntry = function() {
      if (!this.lazyEntries) throw new Error("readEntry() called without lazyEntries:true");
      this._readEntry();
    };
    ZipFile.prototype._readEntry = function() {
      var self = this;
      if (self.entryCount === self.entriesRead) {
        setImmediate(function() {
          if (self.autoClose) self.close();
          if (self.emittedError) return;
          self.emit("end");
        });
        return;
      }
      if (self.emittedError) return;
      var buffer2 = newBuffer(46);
      readAndAssertNoEof(self.reader, buffer2, 0, buffer2.length, self.readEntryCursor, function(err) {
        if (err) return emitErrorAndAutoClose(self, err);
        if (self.emittedError) return;
        var entry = new Entry();
        var signature = buffer2.readUInt32LE(0);
        if (signature !== 33639248) return emitErrorAndAutoClose(self, new Error("invalid central directory file header signature: 0x" + signature.toString(16)));
        entry.versionMadeBy = buffer2.readUInt16LE(4);
        entry.versionNeededToExtract = buffer2.readUInt16LE(6);
        entry.generalPurposeBitFlag = buffer2.readUInt16LE(8);
        entry.compressionMethod = buffer2.readUInt16LE(10);
        entry.lastModFileTime = buffer2.readUInt16LE(12);
        entry.lastModFileDate = buffer2.readUInt16LE(14);
        entry.crc32 = buffer2.readUInt32LE(16);
        entry.compressedSize = buffer2.readUInt32LE(20);
        entry.uncompressedSize = buffer2.readUInt32LE(24);
        entry.fileNameLength = buffer2.readUInt16LE(28);
        entry.extraFieldLength = buffer2.readUInt16LE(30);
        entry.fileCommentLength = buffer2.readUInt16LE(32);
        entry.internalFileAttributes = buffer2.readUInt16LE(36);
        entry.externalFileAttributes = buffer2.readUInt32LE(38);
        entry.relativeOffsetOfLocalHeader = buffer2.readUInt32LE(42);
        if (entry.generalPurposeBitFlag & 64) return emitErrorAndAutoClose(self, new Error("strong encryption is not supported"));
        self.readEntryCursor += 46;
        buffer2 = newBuffer(entry.fileNameLength + entry.extraFieldLength + entry.fileCommentLength);
        readAndAssertNoEof(self.reader, buffer2, 0, buffer2.length, self.readEntryCursor, function(err2) {
          if (err2) return emitErrorAndAutoClose(self, err2);
          if (self.emittedError) return;
          entry.fileNameRaw = buffer2.subarray(0, entry.fileNameLength);
          var fileCommentStart = entry.fileNameLength + entry.extraFieldLength;
          entry.extraFieldRaw = buffer2.subarray(entry.fileNameLength, fileCommentStart);
          entry.fileCommentRaw = buffer2.subarray(fileCommentStart, fileCommentStart + entry.fileCommentLength);
          try {
            entry.extraFields = parseExtraFields(entry.extraFieldRaw);
          } catch (err3) {
            return emitErrorAndAutoClose(self, err3);
          }
          if (self.decodeStrings) {
            var isUtf82 = (entry.generalPurposeBitFlag & 2048) !== 0;
            entry.fileComment = decodeBuffer(entry.fileCommentRaw, isUtf82);
            entry.fileName = getFileNameLowLevel(entry.generalPurposeBitFlag, entry.fileNameRaw, entry.extraFields, self.strictFileNames);
            var errorMessage = validateFileName(entry.fileName);
            if (errorMessage != null) return emitErrorAndAutoClose(self, new Error(errorMessage));
          } else {
            entry.fileComment = entry.fileCommentRaw;
            entry.fileName = entry.fileNameRaw;
          }
          entry.comment = entry.fileComment;
          self.readEntryCursor += buffer2.length;
          self.entriesRead += 1;
          for (var i = 0; i < entry.extraFields.length; i++) {
            var extraField = entry.extraFields[i];
            if (extraField.id !== 1) continue;
            var zip64EiefBuffer = extraField.data;
            var index = 0;
            if (entry.uncompressedSize === 4294967295) {
              if (index + 8 > zip64EiefBuffer.length) {
                return emitErrorAndAutoClose(self, new Error("zip64 extended information extra field does not include uncompressed size"));
              }
              entry.uncompressedSize = readUInt64LE(zip64EiefBuffer, index);
              index += 8;
            }
            if (entry.compressedSize === 4294967295) {
              if (index + 8 > zip64EiefBuffer.length) {
                return emitErrorAndAutoClose(self, new Error("zip64 extended information extra field does not include compressed size"));
              }
              entry.compressedSize = readUInt64LE(zip64EiefBuffer, index);
              index += 8;
            }
            if (entry.relativeOffsetOfLocalHeader === 4294967295) {
              if (index + 8 > zip64EiefBuffer.length) {
                return emitErrorAndAutoClose(self, new Error("zip64 extended information extra field does not include relative header offset"));
              }
              entry.relativeOffsetOfLocalHeader = readUInt64LE(zip64EiefBuffer, index);
              index += 8;
            }
            break;
          }
          if (self.validateEntrySizes && entry.compressionMethod === 0) {
            var expectedCompressedSize = entry.uncompressedSize;
            if (entry.isEncrypted()) {
              expectedCompressedSize += 12;
            }
            if (entry.compressedSize !== expectedCompressedSize) {
              var msg = "compressed/uncompressed size mismatch for stored file: " + entry.compressedSize + " != " + entry.uncompressedSize;
              return emitErrorAndAutoClose(self, new Error(msg));
            }
          }
          self.emit("entry", entry);
          if (!self.lazyEntries) self._readEntry();
        });
      });
    };
    ZipFile.prototype.eachEntry = function() {
      const self = this;
      if (!self.lazyEntries) throw new Error("eachEntry() requires lazyEntries: true");
      if (self.hasEachEntryBeenCalled) throw new Error("eachEntry() must only be called once per ZipFile");
      self.hasEachEntryBeenCalled = true;
      let pendingResolveReject = null;
      self.on("entry", onEntry);
      self.on("end", onEnd);
      self.on("error", onError);
      function cleanup() {
        self.removeListener("entry", onEntry);
        self.removeListener("end", onEnd);
        self.removeListener("error", onError);
        if (self.autoClose) self.close();
      }
      function onEntry(entry) {
        let { resolve } = pendingResolveReject;
        pendingResolveReject = null;
        resolve({ value: entry });
      }
      function onEnd() {
        let { resolve } = pendingResolveReject;
        pendingResolveReject = null;
        cleanup();
        resolve({ done: true });
      }
      function onError(err) {
        let { reject } = pendingResolveReject;
        pendingResolveReject = null;
        cleanup();
        reject(err);
      }
      return {
        [Symbol.asyncIterator]() {
          return this;
        },
        next() {
          const promise = new Promise((resolve, reject) => {
            if (pendingResolveReject != null) throw new Error("next() called before previous Promise was resolved.");
            pendingResolveReject = { resolve, reject };
          });
          self.readEntry();
          return promise;
        },
        return(value2) {
          cleanup();
          return Promise.resolve({ done: true, value: value2 });
        },
        throw(value2) {
          cleanup();
          return Promise.reject(value2);
        }
      };
    };
    ZipFile.prototype.openReadStream = function(entry, options2, callback) {
      var self = this;
      var relativeStart = 0;
      var relativeEnd = entry.compressedSize;
      if (callback == null) {
        callback = options2;
        options2 = null;
      }
      if (options2 == null) {
        options2 = {};
      } else {
        if (options2.decodeFileData === false) {
          if (options2.decrypt != null) {
            throw new Error("cannot use options.decrypt when options.decodeFileData === false");
          }
          if (options2.decompress != null) {
            throw new Error("cannot use options.decompress when options.decodeFileData === false");
          }
        } else {
          if (options2.decrypt != null) {
            if (!entry.isEncrypted()) {
              throw new Error("options.decrypt can only be specified for encrypted entries. See also option decodeFileData.");
            }
            if (options2.decrypt !== false) throw new Error("invalid options.decrypt value: " + options2.decrypt);
            if (entry.isCompressed()) {
              if (options2.decompress !== false) throw new Error("entry is encrypted and compressed, and options.decompress !== false. See also option decodeFileData.");
            }
          }
          if (options2.decompress != null) {
            if (!entry.isCompressed()) {
              throw new Error("options.decompress can only be specified for compressed entries. See also option decodeFileData.");
            }
            if (!(options2.decompress === false || options2.decompress === true)) {
              throw new Error("invalid options.decompress value: " + options2.decompress);
            }
            decompress = options2.decompress;
          }
        }
        if (options2.start != null) {
          relativeStart = options2.start;
          if (relativeStart < 0) throw new Error("options.start < 0");
          if (relativeStart > entry.compressedSize) throw new Error("options.start > entry.compressedSize");
        }
        if (options2.end != null) {
          relativeEnd = options2.end;
          if (relativeEnd < 0) throw new Error("options.end < 0");
          if (relativeEnd > entry.compressedSize) throw new Error("options.end > entry.compressedSize");
          if (relativeEnd < relativeStart) throw new Error("options.end < options.start");
        }
      }
      var rawMode = options2.decodeFileData === false || // Explicitly requested raw.
      (entry.compressionMethod === 0 || // Naturally without compression.
      entry.compressionMethod === 8 && options2.decompress === false) && (!entry.isEncrypted() || // Naturally without encryption.
      options2.decrypt === false);
      if (options2.start != null || options2.end != null) {
        if (!rawMode) throw new Error("start/end range require options.decodeFileData === false for non-trivial encoded entries.");
      }
      if (!self.isOpen) return callback(new Error("closed"));
      if (entry.isEncrypted() && !rawMode) {
        if (options2.decrypt !== false) return callback(new Error("entry is encrypted, and options.decodeFileData !== false"));
      }
      var decompress;
      if (rawMode) {
        decompress = false;
      } else if (entry.compressionMethod === 8) {
        decompress = options2.decodeFileData !== true;
      } else {
        return callback(new Error("unsupported compression method: " + entry.compressionMethod));
      }
      self.readLocalFileHeader(entry, { minimal: true }, function(err, localFileHeader) {
        if (err) return callback(err);
        self.openReadStreamLowLevel(
          localFileHeader.fileDataStart,
          entry.compressedSize,
          relativeStart,
          relativeEnd,
          decompress,
          entry.uncompressedSize,
          callback
        );
      });
    };
    ZipFile.prototype.openReadStreamLowLevel = function(fileDataStart, compressedSize, relativeStart, relativeEnd, decompress, uncompressedSize, callback) {
      var self = this;
      var fileDataEnd = fileDataStart + compressedSize;
      var readStream = self.reader.createReadStream({
        start: fileDataStart + relativeStart,
        end: fileDataStart + relativeEnd
      });
      var endpointStream = readStream;
      if (decompress) {
        var destroyed = false;
        var inflateFilter = zlib.createInflateRaw();
        readStream.on("error", function(err) {
          setImmediate(function() {
            if (!destroyed) inflateFilter.emit("error", err);
          });
        });
        readStream.pipe(inflateFilter);
        if (self.validateEntrySizes) {
          endpointStream = new AssertByteCountStream(uncompressedSize);
          inflateFilter.on("error", function(err) {
            setImmediate(function() {
              if (!destroyed) endpointStream.emit("error", err);
            });
          });
          inflateFilter.pipe(endpointStream);
        } else {
          endpointStream = inflateFilter;
        }
        installDestroyFn(endpointStream, function() {
          destroyed = true;
          if (inflateFilter !== endpointStream) inflateFilter.unpipe(endpointStream);
          readStream.unpipe(inflateFilter);
          readStream.destroy();
        });
      }
      callback(null, endpointStream);
    };
    ZipFile.prototype.readLocalFileHeader = function(entry, options2, callback) {
      var self = this;
      if (callback == null) {
        callback = options2;
        options2 = null;
      }
      if (options2 == null) options2 = {};
      self.reader.ref();
      var buffer2 = newBuffer(30);
      readAndAssertNoEof(self.reader, buffer2, 0, buffer2.length, entry.relativeOffsetOfLocalHeader, function(err) {
        try {
          if (err) return callback(err);
          var signature = buffer2.readUInt32LE(0);
          if (signature !== 67324752) {
            return callback(new Error("invalid local file header signature: 0x" + signature.toString(16)));
          }
          var fileNameLength = buffer2.readUInt16LE(26);
          var extraFieldLength = buffer2.readUInt16LE(28);
          var fileDataStart = entry.relativeOffsetOfLocalHeader + 30 + fileNameLength + extraFieldLength;
          if (fileDataStart + entry.compressedSize > self.fileSize) {
            return callback(new Error("file data overflows file bounds: " + fileDataStart + " + " + entry.compressedSize + " > " + self.fileSize));
          }
          if (options2.minimal) {
            return callback(null, { fileDataStart });
          }
          var localFileHeader = new LocalFileHeader();
          localFileHeader.fileDataStart = fileDataStart;
          localFileHeader.versionNeededToExtract = buffer2.readUInt16LE(4);
          localFileHeader.generalPurposeBitFlag = buffer2.readUInt16LE(6);
          localFileHeader.compressionMethod = buffer2.readUInt16LE(8);
          localFileHeader.lastModFileTime = buffer2.readUInt16LE(10);
          localFileHeader.lastModFileDate = buffer2.readUInt16LE(12);
          localFileHeader.crc32 = buffer2.readUInt32LE(14);
          localFileHeader.compressedSize = buffer2.readUInt32LE(18);
          localFileHeader.uncompressedSize = buffer2.readUInt32LE(22);
          localFileHeader.fileNameLength = fileNameLength;
          localFileHeader.extraFieldLength = extraFieldLength;
          buffer2 = newBuffer(fileNameLength + extraFieldLength);
          self.reader.ref();
          readAndAssertNoEof(self.reader, buffer2, 0, buffer2.length, entry.relativeOffsetOfLocalHeader + 30, function(err2) {
            try {
              if (err2) return callback(err2);
              localFileHeader.fileName = buffer2.subarray(0, fileNameLength);
              localFileHeader.extraField = buffer2.subarray(fileNameLength);
              return callback(null, localFileHeader);
            } finally {
              self.reader.unref();
            }
          });
        } finally {
          self.reader.unref();
        }
      });
    };
    ZipFile.prototype.openReadStreamPromise = function(entry, options2) {
      return new Promise((resolve, reject) => {
        this.openReadStream(entry, options2, function(err, readStream) {
          if (err) return reject(err);
          resolve(readStream);
        });
      });
    };
    ZipFile.prototype.openReadStreamLowLevelPromise = function(fileDataStart, compressedSize, relativeStart, relativeEnd, decompress, uncompressedSize) {
      return new Promise((resolve, reject) => {
        this.openReadStream(fileDataStart, compressedSize, relativeStart, relativeEnd, decompress, uncompressedSize, function(err, readStream) {
          if (err) return reject(err);
          resolve(readStream);
        });
      });
    };
    ZipFile.prototype.readLocalFileHeaderPromise = function(entry, options2) {
      return new Promise((resolve, reject) => {
        this.readLocalFileHeader(entry, options2, function(err, localFileHeader) {
          if (err) return reject(err);
          resolve(localFileHeader);
        });
      });
    };
    function Entry() {
    }
    Entry.prototype.getLastModDate = function(options2) {
      if (options2 == null) options2 = {};
      if (!options2.forceDosFormat) {
        for (var i = 0; i < this.extraFields.length; i++) {
          var extraField = this.extraFields[i];
          if (extraField.id === 21589) {
            var data = extraField.data;
            if (data.length < 5) continue;
            var flags = data[0];
            var HAS_MTIME = 1;
            if (!(flags & HAS_MTIME)) continue;
            var posixTimestamp = data.readInt32LE(1);
            return new Date(posixTimestamp * 1e3);
          } else if (extraField.id === 10) {
            var data = extraField.data;
            if (data.length !== 32) continue;
            if (data.readUInt16LE(4) !== 1) continue;
            if (data.readUInt16LE(6) !== 24) continue;
            var hundredNanoSecondsSince1601 = data.readUInt32LE(8) + 4294967296 * data.readInt32LE(12);
            var millisecondsSince1970 = hundredNanoSecondsSince1601 / 1e4 - 116444736e5;
            return new Date(millisecondsSince1970);
          }
        }
      }
      return dosDateTimeToDate(this.lastModFileDate, this.lastModFileTime, options2.timezone);
    };
    Entry.prototype.canDecodeFileData = function() {
      return !this.isEncrypted() && (this.compressionMethod === 0 || this.compressionMethod === 8);
    };
    Entry.prototype.isEncrypted = function() {
      return (this.generalPurposeBitFlag & 1) !== 0;
    };
    Entry.prototype.isCompressed = function() {
      return this.compressionMethod === 8;
    };
    function LocalFileHeader() {
    }
    function dosDateTimeToDate(date, time, timezone) {
      var day = date & 31;
      var month = (date >> 5 & 15) - 1;
      var year = (date >> 9 & 127) + 1980;
      var millisecond = 0;
      var second = (time & 31) * 2;
      var minute = time >> 5 & 63;
      var hour2 = time >> 11 & 31;
      if (timezone == null || timezone === "local") {
        return new Date(year, month, day, hour2, minute, second, millisecond);
      } else if (timezone === "UTC") {
        return new Date(Date.UTC(year, month, day, hour2, minute, second, millisecond));
      } else {
        throw new Error("unrecognized options.timezone: " + options.timezone);
      }
    }
    function getFileNameLowLevel(generalPurposeBitFlag, fileNameBuffer, extraFields, strictFileNames) {
      var fileName = null;
      for (var i = 0; i < extraFields.length; i++) {
        var extraField = extraFields[i];
        if (extraField.id === 28789) {
          if (extraField.data.length < 6) {
            continue;
          }
          if (extraField.data.readUInt8(0) !== 1) {
            continue;
          }
          var oldNameCrc32 = extraField.data.readUInt32LE(1);
          if (crc32(fileNameBuffer) !== oldNameCrc32) {
            continue;
          }
          fileName = decodeBuffer(extraField.data.subarray(5), true);
          break;
        }
      }
      if (fileName == null) {
        var isUtf82 = (generalPurposeBitFlag & 2048) !== 0;
        fileName = decodeBuffer(fileNameBuffer, isUtf82);
      }
      if (!strictFileNames) {
        fileName = fileName.replace(/\\/g, "/");
      }
      return fileName;
    }
    function validateFileName(fileName) {
      if (fileName.indexOf("\\") !== -1) {
        return "invalid characters in fileName: " + fileName;
      }
      if (/^[a-zA-Z]:/.test(fileName) || /^\//.test(fileName)) {
        return "absolute path: " + fileName;
      }
      if (fileName.split("/").indexOf("..") !== -1) {
        return "invalid relative path: " + fileName;
      }
      return null;
    }
    function parseExtraFields(extraFieldBuffer) {
      var extraFields = [];
      var i = 0;
      while (i < extraFieldBuffer.length - 3) {
        var headerId = extraFieldBuffer.readUInt16LE(i + 0);
        var dataSize = extraFieldBuffer.readUInt16LE(i + 2);
        var dataStart = i + 4;
        var dataEnd = dataStart + dataSize;
        if (dataEnd > extraFieldBuffer.length) throw new Error("extra field length exceeds extra field buffer size");
        var dataBuffer = extraFieldBuffer.subarray(dataStart, dataEnd);
        extraFields.push({
          id: headerId,
          data: dataBuffer
        });
        i = dataEnd;
      }
      return extraFields;
    }
    function readAndAssertNoEof(reader, buffer2, offset, length, position2, callback) {
      if (length === 0) {
        return setImmediate(function() {
          callback(null, newBuffer(0));
        });
      }
      reader.read(buffer2, offset, length, position2, function(err, bytesRead) {
        if (err) return callback(err);
        if (bytesRead < length) {
          return callback(new Error("unexpected EOF"));
        }
        callback();
      });
    }
    util.inherits(AssertByteCountStream, Transform);
    function AssertByteCountStream(byteCount) {
      Transform.call(this);
      this.actualByteCount = 0;
      this.expectedByteCount = byteCount;
    }
    AssertByteCountStream.prototype._transform = function(chunk, encoding, cb) {
      this.actualByteCount += chunk.length;
      if (this.actualByteCount > this.expectedByteCount) {
        var msg = "too many bytes in the stream. expected " + this.expectedByteCount + ". got at least " + this.actualByteCount;
        return cb(new Error(msg));
      }
      cb(null, chunk);
    };
    AssertByteCountStream.prototype._flush = function(cb) {
      if (this.actualByteCount < this.expectedByteCount) {
        var msg = "not enough bytes in the stream. expected " + this.expectedByteCount + ". got only " + this.actualByteCount;
        return cb(new Error(msg));
      }
      cb();
    };
    util.inherits(RandomAccessReader, EventEmitter);
    function RandomAccessReader() {
      EventEmitter.call(this);
      this.refCount = 0;
    }
    RandomAccessReader.prototype.ref = function() {
      this.refCount += 1;
    };
    RandomAccessReader.prototype.unref = function() {
      var self = this;
      self.refCount -= 1;
      if (self.refCount > 0) return;
      if (self.refCount < 0) throw new Error("invalid unref");
      self.close(onCloseDone);
      function onCloseDone(err) {
        if (err) return self.emit("error", err);
        self.emit("close");
      }
    };
    RandomAccessReader.prototype.createReadStream = function(options2) {
      if (options2 == null) options2 = {};
      var start = options2.start;
      var end = options2.end;
      if (start === end) {
        var emptyStream = new PassThrough();
        setImmediate(function() {
          emptyStream.end();
        });
        return emptyStream;
      }
      var stream = this._readStreamForRange(start, end);
      var destroyed = false;
      var refUnrefFilter = new RefUnrefFilter(this);
      stream.on("error", function(err) {
        setImmediate(function() {
          if (!destroyed) refUnrefFilter.emit("error", err);
        });
      });
      installDestroyFn(refUnrefFilter, function() {
        stream.unpipe(refUnrefFilter);
        refUnrefFilter.unref();
        stream.destroy();
      });
      var byteCounter = new AssertByteCountStream(end - start);
      refUnrefFilter.on("error", function(err) {
        setImmediate(function() {
          if (!destroyed) byteCounter.emit("error", err);
        });
      });
      installDestroyFn(byteCounter, function() {
        destroyed = true;
        refUnrefFilter.unpipe(byteCounter);
        refUnrefFilter.destroy();
      });
      return stream.pipe(refUnrefFilter).pipe(byteCounter);
    };
    RandomAccessReader.prototype._readStreamForRange = function(start, end) {
      throw new Error("not implemented");
    };
    RandomAccessReader.prototype.read = function(buffer2, offset, length, position2, callback) {
      var readStream = this.createReadStream({ start: position2, end: position2 + length });
      var writeStream = new Writable();
      var written = 0;
      writeStream._write = function(chunk, encoding, cb) {
        chunk.copy(buffer2, offset + written, 0, chunk.length);
        written += chunk.length;
        cb();
      };
      writeStream.on("finish", callback);
      readStream.on("error", function(error) {
        callback(error);
      });
      readStream.pipe(writeStream);
    };
    RandomAccessReader.prototype.close = function(callback) {
      setImmediate(callback);
    };
    util.inherits(RefUnrefFilter, PassThrough);
    function RefUnrefFilter(context) {
      PassThrough.call(this);
      this.context = context;
      this.context.ref();
      this.unreffedYet = false;
    }
    RefUnrefFilter.prototype._flush = function(cb) {
      this.unref();
      cb();
    };
    RefUnrefFilter.prototype.unref = function(cb) {
      if (this.unreffedYet) return;
      this.unreffedYet = true;
      this.context.unref();
    };
    var cp437 = "\0\u263A\u263B\u2665\u2666\u2663\u2660\u2022\u25D8\u25CB\u25D9\u2642\u2640\u266A\u266B\u263C\u25BA\u25C4\u2195\u203C\xB6\xA7\u25AC\u21A8\u2191\u2193\u2192\u2190\u221F\u2194\u25B2\u25BC !\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~\u2302\xC7\xFC\xE9\xE2\xE4\xE0\xE5\xE7\xEA\xEB\xE8\xEF\xEE\xEC\xC4\xC5\xC9\xE6\xC6\xF4\xF6\xF2\xFB\xF9\xFF\xD6\xDC\xA2\xA3\xA5\u20A7\u0192\xE1\xED\xF3\xFA\xF1\xD1\xAA\xBA\xBF\u2310\xAC\xBD\xBC\xA1\xAB\xBB\u2591\u2592\u2593\u2502\u2524\u2561\u2562\u2556\u2555\u2563\u2551\u2557\u255D\u255C\u255B\u2510\u2514\u2534\u252C\u251C\u2500\u253C\u255E\u255F\u255A\u2554\u2569\u2566\u2560\u2550\u256C\u2567\u2568\u2564\u2565\u2559\u2558\u2552\u2553\u256B\u256A\u2518\u250C\u2588\u2584\u258C\u2590\u2580\u03B1\xDF\u0393\u03C0\u03A3\u03C3\xB5\u03C4\u03A6\u0398\u03A9\u03B4\u221E\u03C6\u03B5\u2229\u2261\xB1\u2265\u2264\u2320\u2321\xF7\u2248\xB0\u2219\xB7\u221A\u207F\xB2\u25A0\xA0";
    function decodeBuffer(buffer2, isUtf82) {
      if (isUtf82) {
        return buffer2.toString("utf8");
      } else {
        var result2 = "";
        for (var i = 0; i < buffer2.length; i++) {
          result2 += cp437[buffer2[i]];
        }
        return result2;
      }
    }
    function readUInt64LE(buffer2, offset) {
      var lower32 = buffer2.readUInt32LE(offset);
      var upper32 = buffer2.readUInt32LE(offset + 4);
      return upper32 * 4294967296 + lower32;
    }
    var newBuffer;
    if (typeof Buffer.allocUnsafe === "function") {
      newBuffer = function(len) {
        return Buffer.allocUnsafe(len);
      };
    } else {
      newBuffer = function(len) {
        return new Buffer(len);
      };
    }
    function installDestroyFn(stream, fn) {
      if (typeof stream.destroy === "function") {
        stream._destroy = function(err, cb) {
          fn();
          if (cb != null) cb(err);
        };
      } else {
        stream.destroy = fn;
      }
    }
    function defaultCallback(err) {
      if (err) throw err;
    }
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

// vscode/src/native-terminal.ts
var vscode2 = __toESM(require("vscode"), 1);
var import_promises5 = require("node:fs/promises");
var import_node_path5 = require("node:path");

// src/execution/workspace.ts
var import_node_path = __toESM(require("node:path"), 1);

// src/output-file.ts
var MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
var MAX_DELIVERY_BYTES = 16 * 1024 * 1024;

// src/execution/workspace.ts
var import_node_fs = require("node:fs");
var import_node_crypto2 = require("node:crypto");
var import_promises = require("node:fs/promises");
var MAX_FILE_BYTES = 5e5;
var WORKTREE_DIRECTORY = "yed1z-worktrees";
var WORKBENCH_TRASH = ".yed1z-trash";
var EXCLUDED = /* @__PURE__ */ new Set([".git", "node_modules", ".venv", "venv", ".next", "dist", "build", ".ssh", ".aws", ".azure", ".gnupg", ".cloudflared", ".codex", WORKBENCH_TRASH, WORKTREE_DIRECTORY]);
var sha256 = (value2) => (0, import_node_crypto2.createHash)("sha256").update(value2).digest("hex");
function protectedPath(relative) {
  return relative.split(/[\\/]/).some((part) => EXCLUDED.has(part) || /^\.env(?:\.|$)/i.test(part) && !/^\.env\.(?:example|sample|template)$/i.test(part) || /^api_keys\.json(?:\.|$)/i.test(part) && !/^api_keys\.json\.(?:example|sample|template)$/i.test(part) || /^(?:id_rsa|id_ed25519|credentials|auth\.json|secrets?\.(?:json|ya?ml|toml))$/i.test(part) || /\.(?:pem|p12|pfx|key)$/i.test(part));
}
function relativePath(value2, label = "path") {
  return checkedPath(value2, label, true);
}
function checkedPath(value2, label, excludeProtected) {
  if (typeof value2 !== "string" || !value2 || value2.length > 4096 || value2.includes("\0") || import_node_path.default.isAbsolute(value2) || value2.includes("\\") || value2.split("/").includes("..") || excludeProtected && protectedPath(value2)) {
    throw new Error(`Invalid ${label}: it must stay inside the configured workspace and cannot include protected credentials.`);
  }
  return value2;
}
async function workspaceRoot(configuredRoot, workspace10 = ".") {
  if (!import_node_path.default.isAbsolute(configuredRoot)) throw new Error("The operator must configure an absolute workspace root.");
  const root = await (0, import_promises.realpath)(configuredRoot), target2 = import_node_path.default.resolve(root, workspace10);
  if (/(?:^|\/)\.git\/yed1z-worktrees\/run_[a-f0-9]{32}$/u.test(workspace10)) {
    if (import_node_path.default.isAbsolute(workspace10) || workspace10.includes("\\") || workspace10.split("/").includes("..") || !target2.startsWith(root.endsWith(import_node_path.default.sep) ? root : root + import_node_path.default.sep)) throw new Error("Managed worktree is outside the configured root.");
    if (await (0, import_promises.realpath)(target2) !== target2) throw new Error("Managed worktree must not use a symlink.");
  } else {
    relativePath(workspace10, "workspace");
    const check4 = new Workspace(root, new AbortController().signal);
    await check4.resolve(workspace10);
  }
  if (!(await (0, import_promises.lstat)(target2)).isDirectory()) throw new Error("Configured workspace is not a directory.");
  return target2;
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
    const root = await (0, import_promises.realpath)(this.root), target2 = import_node_path.default.resolve(root, relative);
    if (target2 !== root && !target2.startsWith(root.endsWith(import_node_path.default.sep) ? root : root + import_node_path.default.sep)) throw new Error("Path escapes the workspace.");
    let cursor = root;
    for (const part of import_node_path.default.relative(root, target2).split(import_node_path.default.sep).filter(Boolean)) {
      cursor = import_node_path.default.join(cursor, part);
      try {
        if ((await (0, import_promises.lstat)(cursor)).isSymbolicLink()) throw new Error("Symlinks are not allowed in workspace tools.");
      } catch (error) {
        if (missing && error.code === "ENOENT") break;
        throw error;
      }
    }
    return target2;
  }
  async readOutput(relative) {
    return this.readBytes(relative, MAX_OUTPUT_BYTES, "8 MiB");
  }
  // Every read pins the file and verifies identity again before publishing
  // any bytes. Consumers of the scratch buffer must copy what they retain.
  async scan(relative, maximum, limit, accept) {
    if (this.previewAllowed && !this.previewAllowed(relative)) throw new Error("Invalid preview path.");
    const target2 = await this.resolve(relative);
    const handle = await (0, import_promises.open)(target2, import_node_fs.constants.O_RDONLY | import_node_fs.constants.O_NONBLOCK | (import_node_fs.constants.O_NOFOLLOW ?? 0));
    try {
      const stat4 = await handle.stat();
      if (!stat4.isFile() || stat4.nlink !== 1) throw new Error("Expected a regular file. External or hard-linked files (hard links) are not allowed.");
      if (stat4.size > maximum) throw new Error(`Expected a regular file up to ${limit}.` + (maximum === MAX_FILE_BYTES ? " Use startLine and endLine for large text logs up to 32 MiB." : ""));
      const bytes = Buffer.allocUnsafe(Math.min(64 * 1024, stat4.size));
      let offset = 0;
      while (offset < stat4.size) {
        this.signal.throwIfAborted();
        const { bytesRead } = await handle.read(bytes, 0, Math.min(stat4.size - offset, bytes.length), offset);
        if (!bytesRead) throw new Error("File changed during delivery.");
        accept(bytes.subarray(0, bytesRead), offset, stat4.size);
        offset += bytesRead;
      }
      this.signal.throwIfAborted();
      const after = await (0, import_promises.lstat)(await this.resolve(relative));
      if (after.dev !== stat4.dev || after.ino !== stat4.ino || after.size !== stat4.size || after.ctimeMs !== stat4.ctimeMs || after.nlink !== 1) throw new Error("File changed during delivery.");
    } finally {
      await handle.close();
    }
  }
  async readBytes(relative, maximum, limit) {
    let output2;
    await this.scan(relative, maximum, limit, (part, offset, size2) => {
      output2 ??= Buffer.alloc(size2);
      part.copy(output2, offset);
    });
    return output2 ?? Buffer.alloc(0);
  }
  /** Streaming text consumers must keep data local until validation finishes. */
  async scanText(relative, explicit, append) {
    const digest5 = (0, import_node_crypto2.createHash)("sha256");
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
      digest5.update(part);
      append(decode(part));
    });
    append(decode());
    return digest5.digest("hex");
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
      for (const entry of (await (0, import_promises.readdir)(folder, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
        if (files.length >= 500) {
          truncated = true;
          break;
        }
        const absolute = import_node_path.default.join(folder, entry.name), relative = import_node_path.default.relative(this.root, absolute).split(import_node_path.default.sep).join("/");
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
    const target2 = await this.resolve(relative, true);
    let before;
    try {
      before = await this.read(relative);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (before !== expectedBefore) throw new Error("File changed during approval. Read it again before writing.");
    await (0, import_promises.mkdir)(import_node_path.default.dirname(target2), { recursive: true });
    await this.resolve(relative, true);
    const flags = import_node_fs.constants.O_RDWR | (import_node_fs.constants.O_NOFOLLOW ?? 0) | (before === void 0 ? import_node_fs.constants.O_CREAT | import_node_fs.constants.O_EXCL : 0);
    const handle = await (0, import_promises.open)(target2, flags, 384);
    try {
      const stat4 = await handle.stat();
      if (!stat4.isFile() || stat4.nlink > 1) throw new Error("Writing non-regular or hard-linked files is not allowed.");
      if (before !== void 0 && (stat4.size > MAX_FILE_BYTES || await handle.readFile("utf8") !== before)) throw new Error("File changed before the write.");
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
async function workspaceDigest(workspace10, files, options2 = {}) {
  const exclude = options2.exclude ?? protectedPath;
  const manifest = (0, import_node_crypto2.createHash)("sha256");
  let entries2 = 0;
  let bytes = 0;
  const scratch = Buffer.allocUnsafe(128 * 1024);
  async function visit(directory, depth) {
    workspace10.signal.throwIfAborted();
    if (depth > 64) throw new Error("Workspace exceeds the verification snapshot depth limit.");
    await workspace10.resolve(import_node_path.default.relative(workspace10.root, directory).split(import_node_path.default.sep).join("/") || ".");
    const children = (await (0, import_promises.readdir)(directory)).sort();
    for (const name of children) {
      const absolute = import_node_path.default.join(directory, name);
      const relative = import_node_path.default.relative(workspace10.root, absolute).split(import_node_path.default.sep).join("/");
      if (exclude(relative)) continue;
      workspace10.signal.throwIfAborted();
      if (++entries2 > 3e4) throw new Error("Workspace exceeds the verification snapshot entry limit.");
      const info = await (0, import_promises.lstat)(absolute);
      if (info.isDirectory()) {
        manifest.update(JSON.stringify(["directory", relative, info.mode & 511]));
        await visit(absolute, depth + 1);
        continue;
      }
      if (info.isSymbolicLink()) {
        manifest.update(JSON.stringify(["symlink", relative, await (0, import_promises.readlink)(absolute)]));
        continue;
      }
      if (!info.isFile()) throw new Error("Workspace contains an unsupported entry for a verification snapshot.");
      bytes += info.size;
      if (bytes > 512 * 1024 * 1024) throw new Error("Workspace exceeds the verification snapshot byte limit.");
      const file = await (0, import_promises.open)(absolute, import_node_fs.constants.O_RDONLY | (import_node_fs.constants.O_NOFOLLOW ?? 0));
      try {
        const opened = await file.stat();
        if (!opened.isFile() || opened.ino !== info.ino || opened.dev !== info.dev) throw new Error("Workspace entry changed during verification.");
        const content = (0, import_node_crypto2.createHash)("sha256");
        const preview = opened.nlink === 1 && options2.canRememberText?.(relative, info.size) ? Buffer.alloc(info.size) : void 0;
        const buffer2 = preview ?? scratch;
        let offset = 0;
        while (offset < info.size) {
          workspace10.signal.throwIfAborted();
          const start = preview ? offset : 0;
          const { bytesRead } = await file.read(buffer2, start, Math.min(scratch.length, info.size - offset), offset);
          if (!bytesRead) throw new Error("Workspace file changed while reading the verification snapshot.");
          content.update(buffer2.subarray(start, start + bytesRead));
          offset += bytesRead;
        }
        const after = await (0, import_promises.lstat)(absolute);
        workspace10.signal.throwIfAborted();
        if (after.dev !== info.dev || after.ino !== info.ino || after.size !== info.size || after.mtimeMs !== info.mtimeMs || after.ctimeMs !== info.ctimeMs || after.mode !== info.mode) {
          throw new Error("Workspace changed while creating the verification snapshot. Retry the check.");
        }
        const digest5 = content.digest("hex");
        files?.set(relative, digest5);
        if (preview) options2.rememberText?.(relative, preview);
        manifest.update(JSON.stringify(["file", relative, info.mode & 511, digest5]));
      } finally {
        await file.close();
      }
    }
  }
  await visit(workspace10.root, 0);
  workspace10.signal.throwIfAborted();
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
function explorerImageMime(path34) {
  const ext = attachmentExtension(path34);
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

// src/shared/preview-media.ts
var formats2 = {
  glb: "model/gltf-binary",
  mp4: "video/mp4",
  webm: "video/webm",
  ogv: "video/ogg",
  wav: "audio/wav",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  flac: "audio/flac",
  m4a: "audio/mp4"
};
function previewMime(path34) {
  const ext = attachmentExtension(path34);
  return Object.hasOwn(formats2, ext) ? formats2[ext] : explorerImageMime(path34);
}
function previewBytes(content, mime) {
  if (mime.startsWith("image/")) return explorerImageBytes(content, mime);
  const bytes = canonicalBase64Bytes(content, MAX_PREVIEW_BYTES);
  if (!bytes || bytes < 12) return;
  const header = atob(content.slice(0, 24));
  switch (mime) {
    case "model/gltf-binary":
      if (bytes >= 32 && header.startsWith("glTF\0\0\0")) return bytes;
      break;
    case "video/mp4":
    case "audio/mp4":
      if (header.slice(4, 8) === "ftyp") return bytes;
      break;
    case "video/webm":
      if (header.startsWith("E\xDF\xA3")) return bytes;
      break;
    case "audio/wav":
      if (bytes >= 44 && header.startsWith("RIFF") && header.slice(8, 12) === "WAVE") return bytes;
      break;
    case "audio/mpeg":
      if (header.startsWith("ID3") || /^\xff[\xe2-\xe7\xf2-\xf7\xfa-\xff]/u.test(header)) return bytes;
      break;
    case "audio/flac":
      if (header.startsWith("fLaC")) return bytes;
      break;
    case "video/ogg":
    case "audio/ogg":
      if (header.startsWith("OggS\0")) return bytes;
  }
}

// src/workbench-image.ts
function workspaceImage(path34, bytes) {
  const imageMime = explorerImageMime(path34);
  if (!bytes.length) return { path: path34, content: "", bytes: 0, sha256: hash(bytes) };
  const content = bytes.toString("base64");
  assert(
    imageMime && explorerImageBytes(content, imageMime) === bytes.length,
    415,
    "IMAGE_FORMAT",
    "Il contenuto non corrisponde al formato dell\u2019immagine."
  );
  return { path: path34, imageMime, content, bytes: bytes.length, sha256: hash(bytes) };
}
function workspacePreview(path34, bytes, expected) {
  const sha2562 = hash(bytes);
  assert(sha2562 === expected, 409, "FILE_CHANGED", "Il file \xE8 cambiato dopo questa operazione.");
  const mediaMime = previewMime(path34);
  const content = bytes.toString("base64");
  assert(
    mediaMime && previewBytes(content, mediaMime) === bytes.length,
    415,
    "PREVIEW_FORMAT",
    "Il formato del file non consente l\u2019anteprima."
  );
  return { path: path34, content, sha256: sha2562, bytes: bytes.length, mediaMime };
}

// src/execution/locate-file.ts
var import_promises2 = require("node:fs/promises");
var import_node_path2 = __toESM(require("node:path"), 1);

// src/shared/chat-destination.ts
var binaryFile = /\.(?:exe|msi|dll|so|dylib|bin|pck|zip|7z|gz|bz2|xz|tar|rar|dmg|apk|pkg|vsix|wasm|pdf|docx?|pptx?|xlsx?|glb|fbx|blend|mp[34]|mov|webm|wav|ogg|flac|mkv|avi|ttf|woff2?)$/i;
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
    import_node_path2.default.isAbsolute(root) && !workbenchProtectedPath(root) && !reserved(root) && await (0, import_promises2.realpath)(root) === root,
    403,
    "PATH_BOUNDARY",
    "Cartella non accessibile."
  );
  const before = await (0, import_promises2.lstat)(root);
  assert(before.isDirectory() && !before.isSymbolicLink(), 403, "PATH_BOUNDARY", "Cartella non accessibile.");
  const workspace10 = new Workspace(root, signal);
  const entries2 = [];
  const key2 = (part) => process.platform === "win32" ? part.toLowerCase() : part;
  const expected = key2(parts[0]);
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
        file = import_node_path2.default.join(file, part);
        if (reserved(file) || file.length > 4096) return;
        const stat4 = await (0, import_promises2.lstat)(file);
        if (stat4.isSymbolicLink() || !stat4.isDirectory() && (!stat4.isFile() || stat4.nlink !== 1)) {
          assert(mode !== "exact", 403, "PATH_BOUNDARY", "Percorso non accessibile.");
          return;
        }
        if (index + 1 < segments.length) {
          if (!stat4.isDirectory()) return;
          continue;
        }
        const canonical2 = await (0, import_promises2.realpath)(file);
        if (import_node_path2.default.relative(file, canonical2) !== "" || reserved(canonical2)) return;
        if (entries2.length >= 100) {
          truncated = true;
          return;
        }
        entries2.push({ name: import_node_path2.default.basename(canonical2), path: canonical2, kind: stat4.isDirectory() ? "directory" : "file" });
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
    const folder = await workspace10.resolve(relative).catch(() => void 0);
    if (!folder || folder !== import_node_path2.default.resolve(root, relative)) {
      truncated = true;
      return;
    }
    if (reserved(folder)) return;
    const stream = await (0, import_promises2.opendir)(folder, { bufferSize: 128 }).catch(() => void 0);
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
      const requested = key2(item.name) === expected;
      const protectedEntry = workbenchProtectedPath(item.name);
      if (protectedEntry && !(requested && buildDirectory.test(item.name))) continue;
      const absolute = import_node_path2.default.join(folder, item.name);
      if (reserved(absolute)) continue;
      if (requested && (parts.length === 1 || item.isDirectory()))
        await probe(import_node_path2.default.posix.join(relative, item.name, ...parts.slice(1)));
      if (protectedEntry || !item.isDirectory()) continue;
      if (depth >= 8 || children >= directoryLimit - visited || absolute.length > 4096 || /^(?:vendor|coverage|__pycache__)$/i.test(item.name)) {
        truncated = true;
        continue;
      }
      const rank = priority + 1 + (depth ? children : 0);
      pending.push({ relative: import_node_path2.default.posix.join(relative, item.name), depth: depth + 1, priority: rank });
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
    await (0, import_promises2.realpath)(root) === root && directoryIdentity(await (0, import_promises2.lstat)(root)) === directoryIdentity(before),
    409,
    "DIRECTORY_CHANGED",
    "La cartella \xE8 cambiata. Aggiorna la vista."
  );
  return { rootPath: root, entries: entries2.sort((a, b) => a.path.localeCompare(b.path, "en")), truncated, coverageVerified: true };
}

// src/execution/workbench-fs.ts
var import_node_path3 = __toESM(require("node:path"), 1);
var import_node_os = __toESM(require("node:os"), 1);
var import_promises3 = require("node:fs/promises");
async function machineFingerprint() {
  const value2 = (await (0, import_promises3.readFile)("/etc/machine-id", "utf8")).trim();
  assert(/^[a-f0-9]{32}$/iu.test(value2), 503, "MACHINE_IDENTITY", "Identit\xE0 fisica del server non disponibile.");
  return "machine-sha256:" + sha256("yed1z-machine-v1\0" + value2.toLowerCase());
}
function isWorkbenchRead(kind) {
  return ["browse-directory", "attest-workspace", "inspect-file", "scan-workbench", "inspect-workbench-entry"].includes(kind);
}
async function entryIdentity(workspace10, relative) {
  const absolute = await workspace10.resolve(relative);
  assert(absolute !== workspace10.root && !workbenchProtectedPath(relative), 403, "PROTECTED_PATH", "Seleziona un file o una sottocartella del progetto.");
  const s = await (0, import_promises3.lstat)(absolute);
  assert(!s.isSymbolicLink() && (s.isFile() || s.isDirectory()), 403, "PROTECTED_PATH", "Il percorso non \xE8 un file o una directory reale.");
  return { path: absolute, name: import_node_path3.default.basename(absolute), kind: s.isDirectory() ? "directory" : "file", identity: sha256(JSON.stringify([absolute, s.dev, s.ino, s.ctimeMs, s.mtimeMs, s.size])) };
}
async function executeWorkbenchTrash(request2) {
  const { operation: op, operationId, signal } = request2;
  assert(op.kind === "trash-workbench-entry" && operationId && /^trash_[a-f0-9]{32}$/u.test(operationId), 400, "RUNNER_REQUEST", "Identificativo cestino non valido.");
  const startedAt = (/* @__PURE__ */ new Date()).toISOString();
  const root = await workspaceRoot(request2.target.workspaceRoot, request2.workspace);
  assert(!workbenchProtectedPath(root), 403, "PROTECTED_PATH", "La root contiene dati riservati.");
  const workspace10 = new Workspace(root, signal);
  const item = await entryIdentity(workspace10, op.path);
  const journal = request2.target.runnerStateDirectory ? await (0, import_promises3.realpath)(request2.target.runnerStateDirectory).catch(() => import_node_path3.default.resolve(request2.target.runnerStateDirectory)) : void 0;
  assert(!journal || !(journal === item.path || journal.startsWith(item.path + import_node_path3.default.sep) || item.path.startsWith(journal + import_node_path3.default.sep)), 403, "RUNNER_STATE_PROTECTED", "Il journal del nodo \xE8 protetto.");
  const unchanged2 = () => ({ ok: false, output: "Il file \xE8 cambiato. Riapri la conferma.", evidence: [] });
  const parentMatches = async () => !op.boundedPath || await (0, import_promises3.realpath)(root) === root && directoryIdentity(await (0, import_promises3.lstat)(root)) === op.directoryIdentity;
  if (op.boundedPath) {
    assert(
      item.kind === "file" && item.name === op.path && (await (0, import_promises3.lstat)(item.path)).nlink === 1,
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
  if (!await parentMatches() || (await entryIdentity(workspace10, op.path)).identity !== op.identity) return unchanged2();
  const metadata = import_node_path3.default.join(root, ".git");
  const git4 = await (0, import_promises3.lstat)(metadata).catch(() => void 0);
  const trash = import_node_path3.default.join(git4?.isDirectory() && !git4.isSymbolicLink() && await (0, import_promises3.realpath)(metadata) === metadata ? metadata : root, WORKBENCH_TRASH);
  assert(!journal || !(journal === trash || journal.startsWith(trash + import_node_path3.default.sep) || trash.startsWith(journal + import_node_path3.default.sep)), 403, "RUNNER_STATE_PROTECTED", "Il journal del nodo \xE8 protetto.");
  await (0, import_promises3.mkdir)(trash, { mode: 448 }).catch((error) => {
    if (error?.code !== "EEXIST") throw error;
  });
  const location = await (0, import_promises3.lstat)(trash);
  assert(location.isDirectory() && !location.isSymbolicLink() && await (0, import_promises3.realpath)(trash) === trash, 403, "PROTECTED_PATH", "Il cestino del progetto deve essere una directory reale.");
  const slot = import_node_path3.default.join(trash, operationId);
  await (0, import_promises3.mkdir)(slot, { mode: 448 });
  const destination = import_node_path3.default.join(slot, item.name);
  try {
    if (!await parentMatches() || await (0, import_promises3.realpath)(slot) !== slot || (await entryIdentity(workspace10, op.path)).identity !== op.identity) {
      await (0, import_promises3.rmdir)(slot).catch(() => {
      });
      return unchanged2();
    }
    signal.throwIfAborted();
    await (0, import_promises3.rename)(item.path, destination);
  } catch (error) {
    await (0, import_promises3.rmdir)(slot).catch(() => {
    });
    throw error;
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
async function repositories(workspace10, cursor, reserved) {
  const start = Date.now(), rootPath = workspace10.root;
  const entries2 = [];
  let visited = 0, bytes = 0, truncated = false;
  const pending = [];
  const children = async (relative, restoring = false) => {
    workspace10.signal.throwIfAborted();
    const absolute = await workspace10.resolve(relative);
    assert(
      absolute === import_node_path3.default.resolve(rootPath, relative) && !reserved(absolute) && !workbenchProtectedPath(relative),
      403,
      "WORKSPACE_ROOT",
      "Cartella non disponibile per la ricerca Git."
    );
    const folders = [];
    const stream = await (0, import_promises3.opendir)(absolute, { bufferSize: 256 });
    for await (const entry of stream) {
      workspace10.signal.throwIfAborted();
      if (entry.isSymbolicLink()) continue;
      if (entry.name === ".git" || process.platform === "win32" && entry.name.toLowerCase() === ".git") {
        if (!restoring && (entry.isDirectory() || entry.isFile()) && !reserved(import_node_path3.default.join(absolute, entry.name))) {
          const repo = { name: import_node_path3.default.basename(absolute), path: absolute, kind: "directory" };
          entries2.push(repo);
          bytes += Buffer.byteLength(JSON.stringify(repo));
        }
      } else if (entry.isDirectory() && !workbenchProtectedPath(entry.name) && !reserved(import_node_path3.default.join(absolute, entry.name))) {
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
      for (let i = names.length - 1; i > index; i--) pending.push(import_node_path3.default.posix.join(parent, names[i]));
      parent = import_node_path3.default.posix.join(parent, component);
    }
    pending.push(parent);
  } else pending.push(".");
  while (pending.length) {
    workspace10.signal.throwIfAborted();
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
      for (let i = names.length - 1; i >= 0; i--) pending.push(import_node_path3.default.posix.join(relative, names[i]));
    } catch (error) {
      workspace10.signal.throwIfAborted();
      if (relative === "." || error instanceof AppError) throw error;
      truncated = true;
    }
  }
  return { rootPath, entries: entries2, truncated, coverageVerified: true };
}
async function scan(workspace10, mode, reserved, adminRoot) {
  if ("repositories" in mode && mode.repositories === true) return repositories(workspace10, mode.cursor, reserved);
  const explorer = "view" in mode && mode.view === "explorer";
  const query = "query" in mode && typeof mode.query === "string" ? mode.query.trim().toLocaleLowerCase() : "";
  assert(query.length >= 2 && query.length <= 120, 400, "FILE_QUERY", "Inserisci almeno due caratteri del nome.");
  const entries2 = [];
  const directories = [{ relative: ".", depth: 0 }];
  let visited = 0, examined = 0, truncated = false;
  for (const { relative, depth } of directories) {
    workspace10.signal.throwIfAborted();
    if (++visited > 600 || entries2.length >= 100 || examined >= 12e3) {
      truncated = true;
      break;
    }
    const absolute = await workspace10.resolve(relative).catch(() => void 0);
    if (!absolute) {
      truncated = true;
      continue;
    }
    if (reserved(absolute)) continue;
    const stream = await (0, import_promises3.opendir)(absolute).catch(() => void 0);
    if (!stream) {
      truncated = true;
      continue;
    }
    for await (const entry of stream) {
      workspace10.signal.throwIfAborted();
      if (++examined > 12e3 || entries2.length >= 100) {
        truncated = true;
        break;
      }
      const item = import_node_path3.default.posix.join(relative, entry.name), full = import_node_path3.default.join(absolute, entry.name);
      if (reserved(full)) continue;
      const child = describeEntry(entry, full, adminRoot ? import_node_path3.default.relative(adminRoot, full) : item, !!adminRoot);
      const matches2 = entry.name.toLocaleLowerCase().includes(query);
      if (child.restriction) {
        if (explorer && matches2) entries2.push(child);
        continue;
      }
      if (workbenchProtectedPath(item) || scanIgnored.has(entry.name.toLowerCase())) {
        if (explorer && matches2) entries2.push(child);
        truncated = true;
        continue;
      }
      if (matches2) entries2.push(child);
      if (entry.isDirectory()) {
        if (depth < 5 && directories.length <= 600) directories.push({ relative: item, depth: depth + 1 });
        else truncated = true;
      }
    }
  }
  return { rootPath: workspace10.root, entries: entries2.sort((a, b) => a.path.localeCompare(b.path, "en")), truncated, coverageVerified: true };
}
async function executeWorkbenchRead(request2) {
  try {
    return await readWorkbench(request2);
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
async function readWorkbench(request2) {
  const startedAt = (/* @__PURE__ */ new Date()).toISOString(), operation = request2.operation;
  assert(isWorkbenchRead(operation.kind), 400, "WORKBENCH_OPERATION", "Operazione di lettura sconosciuta.");
  await request2.assertReadable?.();
  request2.signal.throwIfAborted();
  const root = await workspaceRoot(request2.target.workspaceRoot, request2.workspace);
  assert(!workbenchProtectedPath(root), 403, "PROTECTED_PATH", "La root configurata contiene dati riservati.");
  const adminBrowse = "adminBrowse" in operation && operation.adminBrowse === true && (operation.kind === "inspect-file" || operation.view === "explorer" && (operation.kind === "browse-directory" || !operation.destination));
  const workspace10 = adminBrowse ? new WorkspaceReader(root, request2.signal, adminPreviewAllowed) : new Workspace(root, request2.signal);
  const journal = request2.target.runnerStateDirectory ? await (0, import_promises3.realpath)(request2.target.runnerStateDirectory).catch(() => import_node_path3.default.resolve(request2.target.runnerStateDirectory)) : void 0;
  const reserved = (absolute) => !!journal && (absolute === journal || absolute.startsWith(journal + import_node_path3.default.sep));
  const relative = ("path" in operation ? operation.path : void 0) || ".";
  const browseOnly = workbenchProtectedPath(relative);
  assert(
    !browseOnly || adminBrowse && (operation.kind !== "inspect-file" || adminPreviewAllowed(relative)),
    403,
    "PROTECTED_PATH",
    "Questo percorso consente solo la consultazione del nome."
  );
  const resolved = await workspace10.resolve(relative);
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
    data = await entryIdentity(workspace10, relative);
  } else if (operation.kind === "inspect-file") {
    if (browseOnly && explorerImageMime(relative)) {
      data = { ...workspaceImage(resolved, await workspace10.readOutput(relative)), browseOnly: true };
    } else {
      const content = await workspace10.read(relative);
      data = { path: resolved, content, sha256: sha256(content), bytes: Buffer.byteLength(content), ...browseOnly && { browseOnly: true } };
    }
  } else {
    const before = await (0, import_promises3.lstat)(resolved);
    assert(before.isDirectory() && !before.isSymbolicLink(), 400, "DIRECTORY", "Seleziona una directory reale.");
    if (operation.kind === "attest-workspace") {
      const rootPath = await (0, import_promises3.realpath)(request2.target.workspaceRoot);
      const home = await (0, import_promises3.realpath)(process.platform === "win32" ? "C:\\Users" : import_node_os.default.homedir()).catch(() => void 0);
      const homeRelative = home && import_node_path3.default.relative(rootPath, home);
      const homePath = home && homeRelative !== void 0 && homeRelative !== ".." && !homeRelative.startsWith(".." + import_node_path3.default.sep) && !import_node_path3.default.isAbsolute(homeRelative) ? home : void 0;
      data = {
        schema: "yed1z.workspace.v1",
        homePath,
        targetId: request2.target.id,
        machineIdentity: await machineFingerprint(),
        hostname: import_node_os.default.hostname(),
        rootPath,
        path: await (0, import_promises3.realpath)(resolved),
        relativePath: import_node_path3.default.relative(rootPath, resolved) || ".",
        checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
        directoryIdentity: directoryIdentity(before),
        runnerStateDirectory: journal,
        runnerGeneration: request2.target.runnerGeneration || 1,
        resourceMachineId: request2.target.resourceMachineId || "local:" + import_node_os.default.hostname()
      };
    } else {
      const explorer = operation.kind === "browse-directory" && operation.view === "explorer";
      const entries2 = [];
      let omitted = 0, count = 0;
      for await (const entry of await (0, import_promises3.opendir)(resolved)) {
        request2.signal.throwIfAborted();
        assert(++count <= 2e4, 413, "DIRECTORY_LARGE", "Directory con oltre 20.000 elementi: scegli una sottocartella.");
        const entryPath = import_node_path3.default.join(resolved, entry.name), entryRelative = import_node_path3.default.relative(root, entryPath);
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
        } catch (error) {
          if (error instanceof Error && "status" in error) throw error;
          assert(false, 400, "CURSOR", "Cursore directory non valido.");
        }
      }
      const page = entries2.slice(offset, offset + 200);
      if (!explorer && operation.kind === "browse-directory") {
        for (const item of page) {
          if (item.kind !== "file" || item.restriction || item.browseOnly || !/\.(?:part|partial|crdownload|safetensors|gguf|onnx|bin|pt|pth)$/iu.test(item.name)) continue;
          request2.signal.throwIfAborted();
          const current = await (0, import_promises3.lstat)(item.path).catch(() => void 0);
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
        parent: resolved === root ? void 0 : import_node_path3.default.dirname(resolved),
        entries: page,
        omitted,
        nextCursor: offset + page.length < entries2.length ? Buffer.from(JSON.stringify({ fingerprint, offset: offset + page.length })).toString("base64url") : void 0
      };
    }
    const after = await (0, import_promises3.lstat)(await workspace10.resolve(relative));
    assert(before.dev === after.dev && before.ino === after.ino && !after.isSymbolicLink(), 409, "DIRECTORY_CHANGED", "La directory \xE8 cambiata durante la lettura.");
  }
  await request2.assertReadable?.();
  return { ok: true, output: adminBrowse && operation.kind === "inspect-file" ? "" : JSON.stringify(data), data, evidence: [{ kind: operation.kind, targetId: request2.target.id, workspace: request2.workspace || ".", startedAt, finishedAt: (/* @__PURE__ */ new Date()).toISOString() }] };
}

// web/transport-limits.ts
function isConversationTransfer(method, path34) {
  if (typeof path34 !== "string") return false;
  return (method === "PUT" || method === "GET") && /^\/api\/projects\/[a-zA-Z0-9_-]+\/drafts\/[a-zA-Z0-9_-]+$/.test(path34) || (method === "PATCH" || method === "GET") && /^\/api\/conversations\/[a-zA-Z0-9_-]+\/queue\/[a-zA-Z0-9_-]+$/.test(path34) || method === "POST" && /^\/api\/conversations\/[a-zA-Z0-9_-]+\/(?:messages|rewrite)$/.test(path34);
}
function isExplorerUpload(method, path34) {
  return method === "POST" && typeof path34 === "string" && /^\/api\/(?:workbench\/servers\/(?:configured(?:%3[aA]|:))?[a-zA-Z0-9_-]+|projects\/[a-zA-Z0-9_-]+\/files)\/upload$/.test(path34);
}
function gatewayTimeoutMs(method, path34) {
  if (method === "GET" && typeof path34 === "string" && /^\/api\/bootstrap(?:\?|$)/u.test(path34)) return 2e4;
  return isConversationTransfer(method, path34) ? 3e5 : 12e4;
}

// web/download.ts
function isMediaManifest(path34) {
  return /^\/api\/media\/media_[a-f0-9]{32,64}$/.test(path34);
}
function isMediaFile(path34) {
  return /^\/api\/media\/media_[a-f0-9]{32,64}\/files\/[a-zA-Z0-9_-]{1,80}\.(png|glb|mp4|ogv|zip)$/.test(path34);
}
function isMediaPreview(path34) {
  return /^\/api\/media\/media_[a-f0-9]{32,64}\/preview\/[a-zA-Z0-9_-]{1,80}\.(png|glb|mp4)$/.test(path34);
}
function isDeliveryDownload(path34) {
  return /^\/api\/artifacts\/[a-zA-Z0-9_-]+\/download$/.test(path34) || /^\/api\/studio\/(?:godot|rpg|platformer|puzzle)\/download$/.test(path34) || isMediaManifest(path34) || isMediaFile(path34) || /^\/api\/conversations\/[a-zA-Z0-9_-]+\/deliveries\/download\?revision=[a-f0-9]{64}$/.test(path34);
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

// src/shared/message-limits.ts
var MESSAGE_PAGE_SIZE = 10;

// src/shared/preview-query.ts
function previewDigest(value2) {
  return typeof value2 === "string" && /^[a-f0-9]{64}$/u.test(value2);
}
function validPreviewQuery(params, server) {
  return params.size === 2 && previewDigest(params.get("previewSha256")) && validPreviewPath(params.get("path"), server);
}
function validPreviewPath(path34, server) {
  if (!path34 || path34.length > 4096 || path34.startsWith("/") !== server || /[\\\p{Cc}]/u.test(path34)) return false;
  return (server ? path34.slice(1) : path34).split("/").every((part) => !!part && part !== "." && part !== "..");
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
  const configuredServer = /^\/api\/workbench\/servers\/configured(?:%3[aA]|:)[a-zA-Z0-9_-]+(?:\/(?:tree|file|upload|trash(?:\/trash_[a-f0-9]{32})?|verify|repositories|git|folders|conversations|terminals|terminal-context|files\/find))?$/.test(pathname);
  if (pathname.includes("%") && !configuredServer || pathname.split("/").some((part) => part === "." || part === "..")) throw new Error("Percorso API non consentito.");
  const url = new URL(raw, "https://yed1z.invalid");
  if (url.origin !== "https://yed1z.invalid" || !configuredServer && !isMediaFile(raw) && !isMediaPreview(raw) && !/^\/api\/[a-zA-Z0-9_\/-]+$/.test(url.pathname)) throw new Error("Percorso API non consentito.");
  if (url.search) {
    if (/^\/api\/media\?conversationId=[a-zA-Z0-9_-]{1,200}$/.test(raw)) return raw;
    const fields2 = [...url.searchParams.keys()];
    const eventPath = url.pathname === "/api/events" || /^\/api\/runs\/[a-zA-Z0-9_-]+\/events$/.test(url.pathname);
    const eventCursor = eventPath && fields2.length === 1 && fields2[0] === "after" && /^\d{1,15}$/.test(url.searchParams.get("after") ?? "");
    const sourcePath = /^\/api\/projects\/[a-zA-Z0-9_-]+\/knowledge\/sources\/[a-zA-Z0-9_-]+$/.test(url.pathname);
    const uniqueKeys = new Set(fields2).size === fields2.length;
    const params = url.searchParams;
    if (/^\/api\/(?:workbench\/servers\/(?:configured(?:%3[aA]|:))?[a-zA-Z0-9_-]+|projects\/[a-zA-Z0-9_-]+\/files)\/trash$/.test(url.pathname) && fields2.length === 1 && validPreviewPath(params.get("path"), url.pathname.startsWith("/api/workbench/servers/"))) return raw;
    const filesPath = /^\/api\/projects\/[a-zA-Z0-9_-]+\/(?:files|file)$/.test(url.pathname) || /^\/api\/workbench\/servers\/(?:configured(?:%3[aA]|:))?[a-zA-Z0-9_-]+\/(?:tree|file)$/.test(url.pathname);
    const filesQuery = filesPath && uniqueKeys && (params.has("previewSha256") ? url.pathname.endsWith("/file") && validPreviewQuery(params, url.pathname.startsWith("/api/workbench/servers/")) : url.pathname.endsWith("/file") && params.has("view") ? fields2.length === 2 && params.get("view") === "explorer" && validPreviewPath(params.get("path"), url.pathname.startsWith("/api/workbench/servers/")) : fields2.every((field) => {
      const value2 = params.get(field);
      return field === "path" && value2.length <= 4096 && !/[\\\x00-\x1f\x7f]/.test(value2) && !value2.split("/").includes("..") || field === "cursor" && /^[a-zA-Z0-9_-]{1,4096}$/.test(value2) || field === "view" && value2 === "explorer" && !url.pathname.endsWith("/file");
    }));
    const sourceHash = sourcePath && uniqueKeys && /^[a-f0-9]{64}$/i.test(params.get("hash") ?? "") && fields2.every((field) => field === "hash" || field === "historical" && params.get(field) === "true" || field === "revision" && /^\d{1,10}$/.test(params.get(field)));
    const chatIndex = url.pathname === "/api/bootstrap" && uniqueKeys && params.get("threads") === "index" && fields2.every((k) => k === "threads" || k === "limit" && /^\d{1,3}$/.test(params.get(k)) && Number(params.get(k)) >= 1 && Number(params.get(k)) <= 250 || k === "selected" && /^[a-zA-Z0-9_-]{1,200}$/.test(params.get(k)));
    const messagePage = /^\/api\/conversations\/[a-zA-Z0-9_-]+\/window$/.test(url.pathname) && /^\?before=\d{1,10}(?:&limit=[1-9]\d?)?$/.test(url.search) && (!params.has("limit") || Number(params.get("limit")) <= MESSAGE_PAGE_SIZE);
    const serverThreads = /^\/api\/workbench\/servers\/(?:configured(?:%3[aA]|:))?[a-zA-Z0-9_-]+\/conversations$/.test(url.pathname);
    const gitPath = params.get("path");
    const gitInspection = /^\/api\/workbench\/servers\/(?:configured(?:%3[aA]|:))?[a-zA-Z0-9_-]+\/git$/.test(url.pathname) && uniqueKeys && fields2.length === 2 && /^\d{1,15}$/.test(params.get("version") ?? "") && gitPath?.startsWith("/") && gitPath.length <= 4096 && !/[\\\x00-\x1f\x7f]/.test(gitPath) && !gitPath.split("/").includes("..");
    const repositories2 = /^\/api\/workbench\/servers\/(?:configured(?:%3[aA]|:))?[a-zA-Z0-9_-]+\/repositories$/.test(url.pathname) && uniqueKeys && fields2.every((field) => {
      const value2 = params.get(field);
      return field === "cursor" && /^git_[a-f0-9]{32}$/.test(value2) || field === "root" && value2.startsWith("/") && value2.length <= 4096 && !/[\\\x00-\x1f\x7f]/.test(value2) && !value2.split("/").includes("..");
    });
    const fileSearch = /^\/api\/(?:workbench\/servers\/(?:configured(?:%3[aA]|:))?[a-zA-Z0-9_-]+|projects\/[a-zA-Z0-9_-]+)\/files\/find$/.test(url.pathname) && uniqueKeys && !!params.get("q") && fields2.every((field) => field === "q" && params.get(field).length <= (params.get("locate") === "exact" ? 4096 : 500) && !/[\x00-\x1f\x7f]/.test(params.get(field)) || field === "view" && params.get(field) === "explorer" || field === "locate" && ["1", "exact"].includes(params.get(field)) && params.get("view") === "explorer" || field === "path" && url.pathname.startsWith("/api/workbench/servers/") && params.get(field).length <= 4096 && !/[\\\x00-\x1f\x7f]/.test(params.get(field)) && !params.get(field).split("/").includes(".."));
    const conversationPage = (url.pathname === "/api/conversations" || serverThreads) && uniqueKeys && fields2.every((field) => {
      const value2 = params.get(field);
      if (field === "q") return value2.length <= 500 && !/[\x00-\x1f\x7f]/.test(value2);
      if (field === "device") return url.pathname === "/api/workbench/servers/desktop/conversations" && /^[a-f0-9]{64}$/.test(value2);
      if (field === "archived") return serverThreads && value2 === "1";
      if (field === "projectId") return !serverThreads && /^[a-zA-Z0-9_-]{1,200}$/.test(value2);
      if (field === "scope") return value2 === "mine" || value2 === "team";
      if (field === "cursor") return /^[a-zA-Z0-9_-]{1,2048}$/.test(value2);
      return field === "limit" && /^\d{1,3}$/.test(value2) && Number(value2) > 0 && Number(value2) <= 100;
    });
    const teamPage = /^\/api\/runs\/[a-zA-Z0-9_-]+\/tasks(?:\/[a-zA-Z0-9_-]+\/messages)?$/.test(url.pathname) && uniqueKeys && fields2.every((field) => field === "cursor" && /^\d{1,8}$/.test(params.get(field)) || field === "limit" && /^\d{1,3}$/.test(params.get(field)) && Number(params.get(field)) > 0 && Number(params.get(field)) <= 100);
    const history = (url.pathname === "/api/runs" || url.pathname === "/api/evidence") && uniqueKeys && fields2.every((field) => {
      const value2 = params.get(field);
      if (field === "cursor") return /^[a-zA-Z0-9_-]+$/.test(value2);
      if (field === "limit") return /^\d{1,4}$/.test(value2) && Number(value2) > 0 && Number(value2) <= (url.pathname === "/api/runs" ? 200 : 1e3);
      return (field === "projectId" || field === (url.pathname === "/api/runs" ? "conversationId" : "runId")) && /^[a-zA-Z0-9_-]+$/.test(value2);
    });
    const journey = /^\/api\/projects\/[a-zA-Z0-9_-]+\/journey(?:\/[a-zA-Z0-9_-]+(?:\/notes)?)?$/.test(url.pathname) && uniqueKeys && fields2.every((field) => {
      const value2 = params.get(field);
      return field === "limit" && /^\d{1,3}$/.test(value2) && Number(value2) > 0 && Number(value2) <= 100 || field === "cursor" && /^[a-zA-Z0-9_-]{1,1600}$/.test(value2);
    });
    const candidatePage = /^\/api\/projects\/[a-zA-Z0-9_-]+\/candidates$/.test(url.pathname) && fields2.length === 1 && fields2[0] === "before" && /^[1-9]\d{0,14}$/.test(params.get("before") ?? "");
    if (!filesQuery && !gitInspection && !repositories2 && !fileSearch && !chatIndex && !messagePage && !conversationPage && !teamPage && !eventCursor && !sourceHash && !history && !journey && !candidatePage && !isDeliveryDownload(raw)) throw new Error("Parametri API non consentiti.");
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
async function consumeEvents(response, onEvent, signal, onChunk) {
  if (!response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
    await response.body?.cancel().catch(() => {
    });
    throw new Error("Streaming del gateway non disponibile.");
  }
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer2 = "", data = [], size2 = 0;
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
    void reader.cancel().catch(() => {
    });
  };
  signal.addEventListener("abort", abort, { once: true });
  try {
    signal.throwIfAborted();
    for (; ; ) {
      const part = await reader.read();
      signal.throwIfAborted();
      if (part.done) break;
      onChunk?.();
      buffer2 += decoder.decode(part.value, { stream: true });
      if (buffer2.length > 2e6) throw new Error("Evento troppo grande.");
      let boundary;
      while ((boundary = buffer2.indexOf("\n")) >= 0) {
        line(buffer2.slice(0, boundary).replace(/\r$/, ""));
        signal.throwIfAborted();
        buffer2 = buffer2.slice(boundary + 1);
      }
    }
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
  /** A guest bootstrap can succeed without a key. Verify the bearer identity instead. */
  async verifyKey() {
    const signal = AbortSignal.timeout(15e3);
    let response = await this.request("POST", "/api/auth/verify", {}, signal);
    const legacy = response.status === 404 || response.status === 405;
    if (legacy) {
      await response.body?.cancel();
      response = await this.request("GET", "/api/bootstrap?threads=index&limit=1", void 0, signal);
    }
    const data = await boundedJson(response).catch(() => void 0);
    if (response.status === 401 || response.status === 403) return false;
    if (response.status === 429) throw new Error("Troppi tentativi. Attendi un minuto e riprova.");
    if (!response.ok) throw new Error("Il gateway non ha potuto verificare la chiave (HTTP " + response.status + "). Riprova.");
    if (!data?.user || typeof data.user.id !== "string" || !data.user.id || !legacy && data.ok !== true) {
      throw new Error("La risposta del gateway non \xE8 valida. Controlla la connessione.");
    }
    return data.user.id !== "guest";
  }
  /** Validate one destination afresh without loading messages, evidence or
   * model data. Only an unsupported route on an older gateway uses bootstrap. */
  async fileContext(conversationId) {
    secureEditorEndpoint(this.endpoint);
    const signal = AbortSignal.timeout(15e3);
    if (conversationId !== void 0) {
      if (!/^[a-zA-Z0-9_-]{1,200}$/u.test(conversationId)) throw new Error("Conversazione non valida.");
      const response2 = await this.request("GET", "/api/conversations/" + conversationId + "/file-context", void 0, signal);
      const data2 = await boundedJson(response2);
      if (response2.ok) return data2;
      if (response2.status !== 404 || data2?.code !== "NOT_FOUND") return;
    }
    const url = "/api/bootstrap?threads=index&limit=1" + (conversationId ? "&selected=" + conversationId : "");
    const response = await this.request("GET", url, void 0, signal);
    const data = await boundedJson(response);
    if (response.ok) return data;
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
    const data = await boundedJson(response).catch((error) => {
      if (response.ok) throw error;
      return null;
    });
    if ([401, 403, 404].includes(response.status)) throw new EditorConnectionDenied(data?.error ?? "Accesso alla cartella di VS Code revocato.");
    if (!response.ok) throw new Error(data?.error ?? "Connessione alla cartella di VS Code non riuscita.");
    if (action === "poll" ? !(data?.job === null || typeof data?.job === "object" && !Array.isArray(data.job)) : data?.ok !== true)
      throw new Error("Il gateway non ha confermato la richiesta della cartella di VS Code.");
    return data;
  }
  async request(method, path34, body, signal) {
    const target2 = apiPath(path34);
    const scopedPut = method === "PUT" && [
      /^\/api\/projects\/[a-zA-Z0-9_-]+\/journey\/[a-zA-Z0-9_-]+\/share$/,
      /^\/api\/accounts\/[a-zA-Z0-9_-]+\/delegates$/,
      /^\/api\/projects\/[a-zA-Z0-9_-]+\/drafts\/[a-zA-Z0-9_-]+$/,
      /^\/api\/conversations\/[a-zA-Z0-9_-]+\/checkpoint$/,
      /^\/api\/projects\/[a-zA-Z0-9_-]+\/team-profile$/,
      /^\/api\/runs\/[a-zA-Z0-9_-]+\/grants$/
    ].some((pattern) => pattern.test(target2));
    if (!scopedPut && !["GET", "POST", "PATCH", "DELETE"].includes(method)) throw new Error("Metodo API non consentito.");
    const text = method === "GET" ? void 0 : JSON.stringify(body ?? {});
    const limit = method === "POST" && target2 === "/api/artifacts" ? MAX_ATTACHMENT_REQUEST_BYTES : isConversationTransfer(method, target2) || isExplorerUpload(method, target2) ? 7 * 1024 * 1024 : 3e6;
    if (text && Buffer.byteLength(text) > limit) throw new Error("Richiesta troppo grande.");
    return await fetch(this.endpoint + target2, { method, signal, redirect: "error", headers: { Authorization: "Bearer " + this.token, "Content-Type": "application/json", "X-Client-App": "yed1z-vscode" }, ...text === void 0 ? {} : { body: text } });
  }
};

// vscode/src/workbench-host.ts
var vscode = __toESM(require("vscode"), 1);
var import_promises4 = require("node:fs/promises");
var import_node_crypto3 = require("node:crypto");
var import_node_os2 = require("node:os");
var import_node_path4 = __toESM(require("node:path"), 1);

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
  const aliases = [...new Set(blocks.flatMap((block2) => block2.patterns).filter((pattern) => identifier.test(pattern)))];
  assert(aliases.length <= 256, 400, "SSH_IMPORT", "Al massimo 256 alias per importazione.");
  function applies(pattern, alias2) {
    if (!/^[a-zA-Z0-9_.*?!-]+$/u.test(pattern)) return false;
    return new RegExp("^" + pattern.replace(/[.+^${}()|[\]\\]/gu, "\\$&").replace(/\*/gu, ".*").replace(/\?/gu, ".") + "$", "iu").test(alias2);
  }
  for (const alias2 of aliases) {
    const values = /* @__PURE__ */ new Map(), diagnostics = [];
    for (const block2 of blocks) {
      if (block2.patterns.some((pattern) => pattern.startsWith("!") && applies(pattern.slice(1), alias2)) || !block2.patterns.some((pattern) => !pattern.startsWith("!") && applies(pattern, alias2))) continue;
      for (const [key2, value2] of block2.values) if (!values.has(key2)) values.set(key2, value2);
      diagnostics.push(...block2.diagnostics);
    }
    const hostname7 = values.get("hostname") || alias2, username = values.get("user"), rawPort = values.get("port"), proxyJump = values.get("proxyjump");
    const valid = host.test(hostname7) && (!username || identifier.test(username)) && (!rawPort || /^\d{1,5}$/u.test(rawPort) && Number(rawPort) > 0 && Number(rawPort) <= 65535);
    if (!valid) diagnostics.push("Host, utente o porta richiedono verifica manuale; nessuna espansione di variabili \xE8 eseguita.");
    if (proxyJump) diagnostics.push("ProxyJump richiede un alias gi\xE0 configurato e verificato sul coordinator.");
    const item = {
      alias: alias2,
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
function editorFolderForFile(file) {
  return hostFolders().find((folder) => {
    const relative = import_node_path4.default.relative(folder.uri.fsPath, file);
    return relative !== ".." && !relative.startsWith(".." + import_node_path4.default.sep) && !import_node_path4.default.isAbsolute(relative);
  })?.uri;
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
  const canonical2 = await (0, import_promises4.realpath)(chosen.uri.fsPath);
  if (!(await (0, import_promises4.stat)(canonical2)).isDirectory()) throw new Error("La cartella dell\u2019editor non \xE8 disponibile.");
  return { path: canonical2, machineIdentity: await editorMachineIdentity() };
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
    defaultUri: current ?? (remote ? void 0 : vscode.Uri.file((0, import_node_os2.homedir)()))
  }) ?? [];
  if (!picked) return;
  const onHost = picked.scheme === "file" ? current?.scheme !== "vscode-remote" : remote && picked.scheme === "vscode-remote" && !!picked.authority && (current?.scheme !== "vscode-remote" || picked.authority === current.authority);
  if (!onHost)
    throw new Error("Scegli una cartella del computer che ospita questa finestra di VS Code.");
  return picked;
}
async function editorMachineIdentity() {
  let identity2;
  try {
    identity2 = (await (0, import_promises4.readFile)("/etc/machine-id", "utf8")).trim();
  } catch {
    throw new Error("Questo host non espone un\u2019identit\xE0 macchina verificabile. Usa Remote SSH sul server del progetto oppure il selettore cartelle del gateway.");
  }
  if (!/^[a-f0-9]{32}$/i.test(identity2)) throw new Error("Identit\xE0 macchina non valida: associazione automatica non disponibile.");
  return "machine-sha256:" + (0, import_node_crypto3.createHash)("sha256").update("yed1z-machine-v1\0" + identity2.toLowerCase()).digest("hex");
}
async function openFolder(uri) {
  const folders = vscode.workspace.workspaceFolders;
  const current = folders?.length === 1 ? folders[0]?.uri : void 0;
  if (current?.scheme === uri.scheme && current.authority === uri.authority && current.path.replace(/\/+$/u, "") === uri.path.replace(/\/+$/u, "")) return "unchanged";
  const opened = await vscode.commands.executeCommand("vscode.openFolder", uri, { forceReuseWindow: true });
  return opened === false ? "cancelled" : "requested";
}
async function openVerifiedProjectFolder(directory, signal) {
  if (!runsOnEditorHost()) throw new Error("Apri YED1Z nell\u2019host remoto di questa finestra di VS Code.");
  const canonical2 = await (0, import_promises4.realpath)(directory);
  if (canonical2 !== directory || !(await (0, import_promises4.stat)(canonical2)).isDirectory()) throw new Error("La cartella del progetto \xE8 cambiata. Riapri la destinazione dalla chat.");
  const remote = vscode.workspace.workspaceFolders?.find((folder) => folder.uri.scheme === "vscode-remote")?.uri;
  signal.throwIfAborted();
  return openFolder(remote ? remote.with({ path: canonical2, query: "", fragment: "" }) : vscode.Uri.file(canonical2));
}
async function chooseEditorFolder(signal) {
  const chosen = await pickEditorWorkspaceFolder();
  if (!chosen || signal.aborted) return "cancelled";
  return openFolder(chosen);
}
function supportsLocalProjectFolders() {
  return !vscode.env.remoteName && !!vscode.UIKind && vscode.env.uiKind === vscode.UIKind.Desktop;
}
async function chooseLocalProjectFolder(create, scope, signal) {
  const [picked] = await vscode.window.showOpenDialog({
    title: create ? "YED1Z \xB7 Dove creare la cartella?" : "YED1Z \xB7 Cartella di lavoro su questo PC",
    openLabel: create ? "Scegli cartella superiore" : "Usa questa cartella",
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    defaultUri: scope ? vscode.Uri.file(scope.root) : vscode.workspace.workspaceFolders?.find((folder) => folder.uri.scheme === "file")?.uri ?? vscode.Uri.file((0, import_node_os2.homedir)())
  }) ?? [];
  if (!picked) return;
  if (picked.scheme !== "file" || picked.authority) throw new Error("Scegli una cartella di questo computer.");
  signal?.throwIfAborted();
  await scope?.validate(picked.fsPath);
  if (scope && !create) return picked.fsPath;
  const parent = await (0, import_promises4.realpath)(picked.fsPath);
  const before = await (0, import_promises4.stat)(parent);
  if (!before.isDirectory()) throw new Error("Scegli una cartella di questo computer.");
  if (!create) return parent;
  signal?.throwIfAborted();
  const name = await vscode.window.showInputBox({
    title: "YED1Z \xB7 Nuova cartella",
    prompt: parent,
    ignoreFocusOut: true,
    validateInput: (value2) => validFolderName(value2) ? void 0 : "Inserisci un nome, senza percorso."
  });
  if (name === void 0) return;
  if (!validFolderName(name)) throw new Error("Nome cartella non valido.");
  const current = await (0, import_promises4.stat)(parent);
  if (await (0, import_promises4.realpath)(parent) !== parent || before.dev !== current.dev || before.ino !== current.ino)
    throw new Error("La cartella superiore \xE8 cambiata. Sceglila di nuovo.");
  await scope?.validate(parent, name);
  const directory = import_node_path4.default.join(parent, name);
  signal?.throwIfAborted();
  await (0, import_promises4.mkdir)(directory, { mode: 448 });
  return scope ? directory : await (0, import_promises4.realpath)(directory);
}
async function openLocalProjectFolder(directory, signal) {
  const canonical2 = await (0, import_promises4.realpath)(directory);
  if (canonical2 !== directory || !(await (0, import_promises4.stat)(canonical2)).isDirectory()) throw new Error("La cartella salvata \xE8 cambiata. Sceglila di nuovo.");
  signal.throwIfAborted();
  const uri = vscode.Uri.file(canonical2), folders = vscode.workspace.workspaceFolders ?? [];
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
  for (const alias2 of preview.aliases) {
    lines.push("Host " + alias2.alias);
    if (alias2.hostname) lines.push("  HostName " + alias2.hostname);
    if (alias2.username) lines.push("  User " + alias2.username);
    if (alias2.port) lines.push("  Port " + alias2.port);
    if (alias2.identityConfigured) lines.push("  IdentityFile CONFIGURED_ON_ORIGINAL_HOST");
    if (alias2.proxyJump) lines.push("  ProxyJump " + alias2.proxyJump);
    for (const warning of alias2.diagnostics) lines.push("  # " + warning);
    if (!alias2.supported) lines.push("  ProxyCommand OMITTED_BY_YED1Z");
  }
  return lines.join("\n") + "\n";
}

// vscode/src/native-terminal.ts
var changed = "La destinazione del terminale \xE8 cambiata. Riapri la cartella in YED1Z.";
var NativeTerminals = class {
  sessions = /* @__PURE__ */ new Map();
  async open(client, editor, registered, value2, current) {
    const { userId, serverId, targetId, path: path34, conversationId, choiceId, directoryIdentity: expected } = value2 ?? {};
    if (!vscode2.workspace.isTrusted || !runsOnEditorHost() || typeof userId !== "string" || typeof path34 !== "string") throw new Error(changed);
    let scope;
    if (registered) {
      secureEditorEndpoint(client.endpoint);
      if (!(supportsLocalProjectFolders() || vscode2.env.remoteName === "ssh-remote") || typeof serverId !== "string" || !/^(?:configured:)?[a-zA-Z0-9_-]{1,200}$/u.test(serverId) || typeof targetId !== "string" || !path34.startsWith("/") || path34.length > 4096) throw new Error(changed);
      const response = await client.request(
        "POST",
        "/api/workbench/servers/" + encodeURIComponent(serverId) + "/terminal-context",
        { path: path34 },
        AbortSignal.timeout(3e4)
      );
      const proof = await boundedJson(response);
      if (!response.ok || !proof || proof.userId !== userId || proof.serverId !== serverId || proof.targetId !== targetId || proof.path !== path34 || proof.machineIdentity !== await editorMachineIdentity() || expected !== void 0 && expected !== proof.directoryIdentity) throw new Error(changed);
      const stat4 = await (0, import_promises5.lstat)(path34);
      if (!stat4.isDirectory() || await (0, import_promises5.realpath)(path34) !== path34 || proof.directoryIdentity !== directoryIdentity(stat4)) throw new Error(changed);
      scope = [serverId, targetId, proof.machineIdentity, proof.directoryIdentity];
    } else {
      await editor.authorizeDesktopTarget(client, value2);
      scope = ["desktop", choiceId, conversationId, directoryIdentity(await (0, import_promises5.lstat)(path34))];
      if (!editor.desktopTargetCurrent(client.endpoint, userId, typeof choiceId === "string" ? choiceId : void 0)) throw new Error(changed);
    }
    if (!current() || !vscode2.workspace.isTrusted) return;
    for (const [key3, terminal2] of this.sessions)
      if (!vscode2.window.terminals?.includes(terminal2) || terminal2.exitStatus) this.sessions.delete(key3);
    const key2 = JSON.stringify([client.endpoint, userId, path34, ...scope]);
    let terminal = this.sessions.get(key2);
    if (!terminal) {
      const remote = vscode2.env.remoteName && vscode2.workspace.workspaceFolders?.find((folder) => folder.uri.scheme === "vscode-remote")?.uri;
      const cwd = remote ? remote.with({ path: path34, query: "", fragment: "" }) : vscode2.Uri.file(path34);
      terminal = vscode2.window.createTerminal({ name: "YED1Z \xB7 " + ((0, import_node_path5.basename)(path34) || path34), cwd });
      this.sessions.set(key2, terminal);
    }
    terminal.show();
  }
  clear() {
    this.sessions.clear();
  }
};

// vscode/src/extension.ts
var vscode11 = __toESM(require("vscode"), 1);
var import_node_crypto24 = require("node:crypto");
var import_node_os18 = require("node:os");
var import_node_path36 = __toESM(require("node:path"), 1);

// vscode/src/ide-handoff.ts
var vscode3 = __toESM(require("vscode"), 1);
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
  let commands5;
  try {
    commands5 = new Set(await vscode3.commands.getCommands(true));
  } catch {
    throw new IdeHandoffError("editor_unavailable", "Impossibile verificare le viste disponibili in questa finestra di VS Code.");
  }
  return Object.keys(surfaces).map((surface) => commands5.has(surfaces[surface]) ? { surface, available: true } : { surface, available: false, reason: "command-unavailable" });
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
    await vscode3.commands.executeCommand(surfaces[surface]);
  } catch {
    throw new IdeHandoffError("editor_surface_unavailable", "La vista non \xE8 pi\xF9 disponibile nella finestra corrente di VS Code.");
  }
}
function controlRoomUrl(endpoint2, value2) {
  if (!value2 || typeof value2 !== "object" || Array.isArray(value2)) throw new IdeHandoffError("invalid_portal_link", "Destinazione Control Room non valida.");
  const context = value2;
  if (Object.keys(context).some((key2) => key2 !== "view" && key2 !== "projectId") || !["workspace", "servers", "control"].includes(String(context.view)) || typeof context.view !== "string" || context.projectId !== void 0 && (typeof context.projectId !== "string" || !/^[a-zA-Z0-9_-]{1,200}$/.test(context.projectId))) {
    throw new IdeHandoffError("invalid_portal_link", "Destinazione Control Room non valida.");
  }
  const link4 = context;
  const fragment = new URLSearchParams({ view: link4.view, ...link4.projectId ? { project: link4.projectId } : {} });
  return `${gatewayUrl(endpoint2)}/control#${fragment}`;
}
async function openControlRoom(endpoint2, context) {
  const url = controlRoomUrl(endpoint2, context);
  try {
    if (!await vscode3.env.openExternal(vscode3.Uri.parse(url))) throw new Error();
  } catch {
    throw new IdeHandoffError("portal_unavailable", "Impossibile aprire Control Room nel browser.");
  }
}

// vscode/src/personal-cli.ts
var vscode4 = __toESM(require("vscode"), 1);
var import_node_child_process = require("node:child_process");
var import_promises6 = require("node:fs/promises");
var import_node_fs2 = require("node:fs");
var import_node_os3 = require("node:os");
var import_node_path6 = __toESM(require("node:path"), 1);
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
  const directories = [...(process.env.PATH ?? "").split(import_node_path6.default.delimiter), import_node_path6.default.join((0, import_node_os3.homedir)(), ".local", "bin")];
  for (const directory of new Set(directories.filter((entry) => import_node_path6.default.isAbsolute(entry)))) {
    const candidate = import_node_path6.default.join(directory, executable);
    try {
      await (0, import_promises6.access)(candidate, import_node_fs2.constants.X_OK);
      if ((await (0, import_promises6.stat)(candidate)).isFile()) return candidate;
    } catch {
    }
  }
  throw new Error(`Installa ${name} sulla macchina collegata a VS Code e riprova.`);
}
function personalEnvironment(overrides) {
  const env9 = { ...process.env };
  for (const key2 of Object.keys(env9)) if (overrides.includes(key2.toUpperCase())) delete env9[key2];
  return env9;
}
async function claudeLoginStatus(executable, cwd, env9) {
  const result2 = await exec(
    executable,
    ["auth", "status", "--json"],
    { cwd, env: { ...env9, NO_COLOR: "1" }, timeout: 8e3, maxBuffer: 64 * 1024 }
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
  if (!vscode4.workspace.isTrusted) return "workspace-untrusted";
  let executable;
  try {
    executable = await findCli("claude", "Claude Code");
  } catch {
    return "not-installed";
  }
  return claudeLoginStatus(executable, (0, import_node_os3.homedir)(), personalEnvironment(claudeOverrides));
}
async function openClaudeSignIn() {
  if (!vscode4.workspace.isTrusted) throw new Error("Rendi attendibile la cartella in VS Code per accedere a Claude Code.");
  const executable = await findCli("claude", "Claude Code");
  showPersonalTerminal("Claude Code \xB7 Accesso", (0, import_node_os3.homedir)(), executable, claudeOverrides, ["auth", "login", "--claudeai"]);
}
async function openPersonalCli(cli, modelId, remoteControl = false) {
  const claude = cli === "claude";
  const name = claude ? "Claude Code" : "Codex";
  const model = claude ? typeof modelId === "string" ? claudeModelVersion(modelId)?.upstreamId : void 0 : typeof modelId === "string" && /^[a-z0-9][a-z0-9._-]{0,119}$/u.test(modelId) ? modelId : void 0;
  if (modelId !== void 0 && !model) throw new Error(`Modello ${name} non valido.`);
  if (!vscode4.workspace.isTrusted) throw new Error(`Rendi attendibile la cartella in VS Code per aprire ${name}.`);
  const folders = (vscode4.workspace.workspaceFolders ?? []).filter((folder2) => ["file", "vscode-remote"].includes(folder2.uri.scheme));
  const active = vscode4.window.activeTextEditor?.document.uri;
  const activeFolder = active && vscode4.workspace.getWorkspaceFolder(active);
  const folder = folders.find((entry) => entry === activeFolder) ?? folders[0];
  if (!folder && vscode4.workspace.workspaceFolders?.length) throw new Error("Apri una cartella della macchina collegata a VS Code.");
  const cwd = await (0, import_promises6.realpath)(folder?.uri.fsPath ?? (0, import_node_os3.homedir)());
  if (!(await (0, import_promises6.stat)(cwd)).isDirectory()) throw new Error("La cartella di VS Code non \xE8 disponibile.");
  const executable = await findCli(cli, name);
  const overrides = claude ? claudeOverrides : codexOverrides;
  const args = claude ? remoteControl ? ["--remote-control"] : [] : codexConfig;
  const env9 = personalEnvironment(overrides);
  let subscription = false;
  if (claude) subscription = await claudeLoginStatus(executable, cwd, env9) === "signed-in";
  else try {
    const { stdout, stderr } = await exec(
      executable,
      [...args, "login", "status"],
      { cwd, env: { ...env9, NO_COLOR: "1" }, timeout: 8e3, maxBuffer: 64 * 1024 }
    );
    subscription = [stdout.trim(), stderr.trim()].includes("Logged in using ChatGPT");
  } catch {
  }
  if (!subscription) throw new Error(`Accedi con il tuo abbonamento su questa macchina usando ${claude ? "claude auth login" : "codex login"}, poi riprova.`);
  const launch2 = remoteControl ? "Avvia Controllo remoto" : `Apri ${name}`;
  const billing = claude ? "Uso incluso: mantieni disattivato l\u2019utilizzo extra nel tuo account Claude." : "Quote, crediti e ricarica seguono le impostazioni del profilo ChatGPT attivo in questo terminale.";
  const remoteDetail = remoteControl ? "Claude Code resta in esecuzione qui. Per continuare nel browser, apri il collegamento claude.ai mostrato nel terminale." : void 0;
  if (await vscode4.window.showInformationMessage(remoteControl ? "Avviare Claude Code con Controllo remoto?" : `Aprire ${name} con la tua sessione personale?`, {
    modal: true,
    detail: [[model, (0, import_node_os3.hostname)(), cwd].filter(Boolean).join(" \xB7 "), remoteDetail, billing].filter(Boolean).join("\n\n")
  }, launch2) !== launch2) return false;
  showPersonalTerminal(remoteControl ? "Claude Code \xB7 Controllo remoto" : `${name} \xB7 Abbonamento`, folder?.uri ?? cwd, executable, overrides, args, model);
  return true;
}
function showPersonalTerminal(name, cwd, executable, overrides, args, model = "") {
  const terminal = vscode4.window.createTerminal({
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

// vscode/src/editor-session.ts
var import_node_crypto16 = require("node:crypto");
var import_promises31 = require("node:fs/promises");
var import_node_os14 = require("node:os");
var import_promises32 = require("node:timers/promises");
var vscode5 = __toESM(require("vscode"), 1);

// src/editor-workspace-protocol.ts
var operations = /* @__PURE__ */ new Set(["export-asset", "browse-directory", "search-workbench-text", "read", "read-output", "inspect-workbench-entry", "inspect-terminal", "scan-workbench", "process", "create-directory", "write", "trash-workbench-entry"]);
function editorOperation(operation) {
  return operations.has(operation.kind);
}
var EDITOR_READ_LIMIT = 4;
var readOperations = /* @__PURE__ */ new Set(["browse-directory", "search-workbench-text", "read", "read-output", "inspect-workbench-entry", "inspect-terminal", "scan-workbench"]);
function concurrentEditorRead(operation) {
  return readOperations.has(operation.kind);
}
var EDITOR_NATIVE_CONSENT_MS = 12e4;

// src/execution/editor-files.ts
var import_promises30 = require("node:fs/promises");
var import_node_os13 = require("node:os");
var import_node_path26 = __toESM(require("node:path"), 1);

// src/execution/asset-export.ts
var import_node_path9 = __toESM(require("node:path"), 1);
var import_node_crypto4 = require("node:crypto");
var import_node_fs3 = require("node:fs");
var import_promises9 = require("node:fs/promises");
var import_node_util2 = require("node:util");

// src/media/files.ts
var MiB = 1024 ** 2;
var formats3 = {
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
  assert(valid && bytes.length <= 64 * MiB, 422, "MEDIA_FORMAT", "File multimediale danneggiato o formato non supportato.");
  return { name, mime: formats3[ext], bytes: bytes.length, sha256: hash(bytes) };
}

// src/execution/workspace-scope.ts
var import_node_path8 = __toESM(require("node:path"), 1);
var import_promises8 = require("node:fs/promises");

// src/resource-quarantine.ts
var import_node_path7 = __toESM(require("node:path"), 1);
var import_node_os4 = __toESM(require("node:os"), 1);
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
async function canonicalWorkspaceResource(target2, workspace10 = ".") {
  if (!import_node_path7.default.isAbsolute(target2.workspaceRoot) || import_node_path7.default.isAbsolute(workspace10) || workspace10.includes("\\") || workspace10.includes("\0") || workspace10.split("/").includes("..")) {
    throw new Error("Invalid configured workspace resource.");
  }
  const root = import_node_path7.default.resolve(target2.workspaceRoot), destination = import_node_path7.default.resolve(root, workspace10);
  if (destination !== root && !destination.startsWith(root.endsWith(import_node_path7.default.sep) ? root : root + import_node_path7.default.sep)) throw new Error("Workspace is outside the configured execution root.");
  const machineId = target2.resourceMachineId ?? (target2.kind === "local" ? `local:${import_node_os4.default.hostname()}` : `node:${target2.nodeId}`);
  if (!machineId || machineId.length > 300 || /[\r\n\0]/u.test(machineId)) throw new Error("Invalid execution resource machine identity.");
  return { machineId, path: target2.kind === "local" ? await canonicalLocal(destination) : import_node_path7.default.posix.normalize(destination) };
}
function workspaceResourcesOverlap(a, b) {
  if (a.machineId !== b.machineId) return false;
  const left = import_node_path7.default.posix.normalize(a.path), right = import_node_path7.default.posix.normalize(b.path);
  return left === right || left.startsWith(right === "/" ? "/" : right + "/") || right.startsWith(left === "/" ? "/" : left + "/");
}

// src/execution/workspace-scope.ts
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
    import_node_path8.default.posix.normalize(value2) === value2 && value2 !== "." && !workbenchProtectedPath(value2),
    403,
    "WORKSPACE_PATH",
    "Scegli un file o una sottocartella nel workspace autorizzato."
  );
  return value2;
}
async function assertNarrowWorkspace(target2, workspace10, operation) {
  if (target2.workspaceSubdirectoriesOnly !== true) return;
  const leaf = boundedWritePath(operation);
  const resource = await canonicalWorkspaceResource(target2, leaf ? import_node_path8.default.posix.join(workspace10 ?? ".", leaf) : workspace10);
  const root = target2.kind === "local" ? await (0, import_promises8.realpath)(target2.workspaceRoot) : import_node_path8.default.posix.normalize(target2.workspaceRoot);
  if (operation?.kind === "process" && operation.serverExecution?.mode === "native-v1" && operation.serverExecution.path === root && resource.path === root && (workspace10 ?? ".") === "." && target2.kind === "local" && root !== "/") return;
  assert(resource.path !== root && resource.path.startsWith(root === "/" ? "/" : root + "/"), 409, "WORKSPACE_SCOPE", "Seleziona una sottocartella del server: la root di navigazione non \xE8 un workspace modificabile.");
  if (target2.runnerStateDirectory) {
    const protectedPath2 = target2.kind === "local" ? await (0, import_promises8.realpath)(target2.runnerStateDirectory).catch(() => import_node_path8.default.resolve(target2.runnerStateDirectory)) : import_node_path8.default.posix.normalize(target2.runnerStateDirectory);
    assert(!workspaceResourcesOverlap(resource, { machineId: resource.machineId, path: protectedPath2 }), 409, "RUNNER_STATE_PROTECTED", "La cartella si sovrappone al journal del nodo. Seleziona un progetto disgiunto.");
  }
}

// src/execution/asset-export.ts
function assetDestination(destination, extension) {
  const name = relativePath(destination);
  assert(
    name.length <= 2048 && import_node_path9.default.posix.normalize(name) === name && !workbenchProtectedPath(name) && import_node_path9.default.posix.extname(name).toLowerCase() === "." + extension && !/[:<>?"|*\x00-\x1f\x7f]/u.test(name) && !name.split("/").some((part) => /[. ]$/u.test(part) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part)),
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
  const name = assetDestination(op.path, import_node_path9.default.posix.extname(op.file.name).slice(1));
  const manifestSha256 = op.kind === "receive-asset" ? op.manifestSha256 : op.manifest && sha256(op.manifest);
  return [{ path: name, beforeSha256: null, sha256: op.file.sha256 }, ...manifestSha256 ? [
    { path: name + ".manifest.json", beforeSha256: null, sha256: manifestSha256 }
  ] : []];
}
function assetApproval(op, targetId, workspace10, identity2) {
  assert(typeof identity2 === "string" && /^[a-f0-9]{64}$/u.test(identity2), 409, "EDITOR_APPROVAL", "Identit\xE0 di destinazione non valida.");
  const files = outputs(op);
  const detail = [
    "Destinazione " + targetId,
    "Workspace " + workspace10,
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
    workspace: workspace10,
    digest: sha256(detail)
  };
}
function createAssetFiles(request2, read) {
  return publishAsset(request2, async (identity2) => {
    const approval2 = assetApproval(request2.operation, request2.target.id, request2.workspace ?? ".", identity2);
    if (!await request2.approve(approval2)) return;
    request2.signal.throwIfAborted();
    await request2.assertWritable();
    return { bytes: await read(), manifest: request2.operation.manifest };
  });
}
async function publishAsset(request2, deliver, beforeEffect) {
  const { target: target2, operation: op, signal, operationId, assertWritable } = request2;
  const files = outputs(op), startedAt = (/* @__PURE__ */ new Date()).toISOString();
  assert(target2.kind === "local" && assertWritable && operationId, 403, "MEDIA_TARGET", "Destinazione non autorizzata.");
  const check4 = async () => {
    signal.throwIfAborted();
    await assertWritable();
    for (const file of files) await assertNarrowWorkspace(target2, request2.workspace, { kind: "write", boundedPath: true, path: file.path, content: "" });
    signal.throwIfAborted();
  };
  await check4();
  const root = await workspaceRoot(target2.workspaceRoot, request2.workspace), ws = new Workspace(root, signal);
  const rootId = directoryIdentity(await (0, import_promises9.lstat)(root));
  const parent = import_node_path9.default.posix.dirname(op.path);
  const inspect2 = async () => {
    assert(
      await workspaceRoot(target2.workspaceRoot, request2.workspace) === root && directoryIdentity(await (0, import_promises9.lstat)(root)) === rootId,
      409,
      "MEDIA_FOLDER",
      "La cartella del progetto \xE8 cambiata."
    );
    for (const file of files) {
      const destination = await ws.resolve(file.path, true);
      const stat4 = await (0, import_promises9.lstat)(destination).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
      assert(!stat4, 409, "MEDIA_EXISTS", "Destinazione gi\xE0 esistente. Scegli un nuovo nome per il file e il manifest.");
    }
    let current = parent;
    while (true) {
      try {
        const stat4 = await (0, import_promises9.lstat)(await ws.resolve(current));
        assert(stat4.isDirectory(), 409, "MEDIA_FOLDER", "Scegli una cartella di destinazione.");
        return sha256(JSON.stringify([current, directoryIdentity(stat4)]));
      } catch (error) {
        if (current === "." || error.code !== "ENOENT") throw error;
        current = import_node_path9.default.posix.dirname(current);
      }
    }
  };
  const identity2 = await inspect2();
  const delivery = await deliver(identity2);
  if (!delivery) return { ok: false, denied: true, evidence: [], output: "Esportazione non approvata.", data: { identity: identity2 } };
  const { bytes, manifest } = delivery;
  assert(
    (0, import_node_util2.isDeepStrictEqual)(outputs({ kind: "export-asset", path: op.path, jobId: op.jobId, file: op.file, manifest }), files),
    409,
    "MEDIA_DIGEST",
    "Manifest diverso dalla ricevuta originale."
  );
  assert((0, import_node_util2.isDeepStrictEqual)(describeFile(op.file.name, bytes, false), op.file), 409, "MEDIA_DIGEST", "File diverso dalla ricevuta originale.");
  await check4();
  assert(await inspect2() === identity2, 409, "MEDIA_FOLDER", "La cartella \xE8 cambiata durante l\u2019approvazione.");
  const destinationFolder = await ws.resolve(parent, true);
  signal.throwIfAborted();
  beforeEffect?.();
  await (0, import_promises9.mkdir)(destinationFolder, { recursive: true, mode: 448 });
  const folder = await ws.resolve(parent), folderId = directoryIdentity(await (0, import_promises9.lstat)(folder));
  const contents = [bytes, ...manifest ? [Buffer.from(manifest)] : []];
  const staged = [];
  try {
    for (const [index, file] of files.entries()) {
      signal.throwIfAborted();
      const destination = await ws.resolve(file.path, true);
      const name = import_node_path9.default.join(folder, ".yed1z-" + (0, import_node_crypto4.randomUUID)() + ".tmp");
      const handle = await (0, import_promises9.open)(name, "wx", 384);
      try {
        staged.push({ name, identity: directoryIdentity(await handle.stat()), destination });
        await handle.writeFile(contents[index], { signal });
        await handle.sync();
      } finally {
        await handle.close();
      }
    }
    await check4();
    for (const file of staged) {
      signal.throwIfAborted();
      const stat4 = await (0, import_promises9.lstat)(file.name);
      assert(await ws.resolve(parent) === folder && directoryIdentity(await (0, import_promises9.lstat)(folder)) === folderId && directoryIdentity(stat4) === file.identity && stat4.nlink === 1 && stat4.isFile(), 409, "MEDIA_CHANGED", "Destinazione cambiata.");
      await (0, import_promises9.link)(file.name, file.destination);
    }
  } finally {
    for (const file of staged) {
      const stat4 = await (0, import_promises9.lstat)(file.name).catch(() => void 0);
      if (stat4 && directoryIdentity(stat4) === file.identity) await (0, import_promises9.unlink)(file.name);
    }
  }
  for (const [index, file] of files.entries()) {
    const handle = await (0, import_promises9.open)(await ws.resolve(file.path), import_node_fs3.constants.O_RDONLY | import_node_fs3.constants.O_NONBLOCK | (import_node_fs3.constants.O_NOFOLLOW ?? 0));
    try {
      const stat4 = await handle.stat();
      assert(stat4.isFile() && stat4.nlink === 1 && directoryIdentity(stat4) === staged[index].identity && stat4.size === contents[index].length, 409, "EXECUTION_UNCERTAIN", "File esportato non verificabile.");
      const digest5 = (0, import_node_crypto4.createHash)("sha256");
      signal.throwIfAborted();
      for await (const chunk of handle.createReadStream({ signal, autoClose: false, end: stat4.size - 1 })) digest5.update(chunk);
      const saved = await (0, import_promises9.lstat)(await ws.resolve(file.path));
      assert(directoryIdentity(saved) === staged[index].identity && saved.nlink === 1 && saved.ctimeMs === stat4.ctimeMs && digest5.digest("hex") === file.sha256, 409, "EXECUTION_UNCERTAIN", "Contenuto esportato non verificabile.");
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
      targetId: target2.id,
      workspace: request2.workspace ?? ".",
      startedAt,
      finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
      outputSha256: sha256(output2)
    }]
  };
}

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

// src/execution/server-command.ts
var import_node_path12 = __toESM(require("node:path"), 1);
var import_node_os6 = require("node:os");
var import_node_fs6 = require("node:fs");
var import_promises12 = require("node:fs/promises");
var import_node_crypto8 = require("node:crypto");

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
var import_node_path11 = __toESM(require("node:path"), 1);
var import_node_os5 = require("node:os");
var import_node_crypto7 = require("node:crypto");
var import_node_fs5 = require("node:fs");
var import_promises11 = require("node:fs/promises");

// src/execution/process.ts
var import_node_child_process2 = require("node:child_process");
var import_node_crypto5 = require("node:crypto");
var MAX_OUTPUT = 96e3;
var GATED_PROCESS = 'const fs=require("node:fs"),cp=require("node:child_process");if(fs.readFileSync(3,"utf8")!=="execute")process.exit(125);const a=JSON.parse(process.argv[1]),n=Number(process.argv[2]||0);const p=cp.spawn(a[0],a.slice(1),{stdio:["inherit","inherit","inherit","ignore",...Array.from({length:n},(_,i)=>4+i)],shell:false});p.on("error",e=>{console.error(e.message);process.exit(127)});p.on("exit",(code,signal)=>{if(signal)process.kill(process.pid,signal);else process.exit(code??1)});';
function cleanEnvironment() {
  const env9 = {};
  for (const key2 of ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TMPDIR", "SystemRoot", "COMSPEC", "PATHEXT"]) {
    if (process.env[key2] !== void 0) env9[key2] = process.env[key2];
  }
  env9.GIT_TERMINAL_PROMPT = "0";
  env9.GIT_CONFIG_NOSYSTEM = "1";
  return env9;
}
async function runProcess(argv, options2) {
  if (!argv.length || argv.length > (options2.passFiles ? 24e3 : 100) || argv.some((v) => typeof v !== "string" || v.length > 16384 || v.includes("\0")) || !argv[0]) throw new Error("Invalid configured command argv.");
  if (options2.passFiles && (options2.passFiles.length > 8 || options2.passFiles.some((fd) => !Number.isSafeInteger(fd) || fd < 0))) throw new Error("Invalid inherited execution descriptors.");
  options2.signal.throwIfAborted();
  const timeoutMs = options2.timeoutMs ?? 9e4;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 50 || timeoutMs > 18e5) throw new Error("Invalid execution timeout.");
  return await new Promise((resolve, reject) => {
    const startedAt = (/* @__PURE__ */ new Date()).toISOString();
    const environment = cleanEnvironment();
    if (options2.userSystemd && process.platform === "linux" && process.getuid) environment.XDG_RUNTIME_DIR = "/run/user/" + process.getuid();
    if (options2.directServerPath) {
      environment.PATH = options2.directServerPath;
      delete environment.GIT_CONFIG_NOSYSTEM;
    }
    for (const [key2, value2] of Object.entries(options2.artifactEnvironment ?? {})) {
      if (!/^YED1Z_(?:ARTIFACT|PREVIOUS_ARTIFACT)_[A-Z_]+$/u.test(key2) || typeof value2 !== "string" || value2.includes("\0") || value2.length > 16384) throw new Error("Invalid artifact environment.");
      environment[key2] = value2;
    }
    const child = (0, import_node_child_process2.spawn)(options2.onProcess ? process.execPath : argv[0], options2.onProcess ? ["-e", GATED_PROCESS, JSON.stringify(argv), String(options2.passFiles?.length ?? 0)] : argv.slice(1), {
      cwd: options2.cwd,
      shell: false,
      env: environment,
      windowsHide: true,
      detached: process.platform !== "win32",
      stdio: ["pipe", "pipe", "pipe", options2.onProcess ? "pipe" : "ignore", ...options2.passFiles ?? []]
    });
    let output2 = "", size2 = 0, timedOut = false, cancelled = false, stopping = false;
    const digest5 = (0, import_node_crypto5.createHash)("sha256");
    const append = (chunk) => {
      size2 += chunk.length;
      digest5.update(chunk);
      const text = chunk.toString("utf8");
      output2 = (output2 + text).slice(-MAX_OUTPUT);
      options2.onData?.(text);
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
    options2.signal.addEventListener("abort", onAbort, { once: true });
    const cleanup = () => {
      clearTimeout(timer);
      options2.signal.removeEventListener("abort", onAbort);
    };
    child.on("spawn", () => {
      if (!options2.onProcess) return;
      const gate = child.stdio[3];
      try {
        if (child.pid) options2.onProcess({ pid: child.pid, state: "started" });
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
        if (options2.onProcess && child.pid) options2.onProcess({ pid: child.pid, state: "closed" });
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
        outputSha256: digest5.digest("hex"),
        startedAt,
        finishedAt: (/* @__PURE__ */ new Date()).toISOString()
      });
    });
    child.stdin.end(options2.input ?? "");
    if (options2.signal.aborted) onAbort();
  });
}

// src/execution/dependency-links.ts
var import_node_fs4 = require("node:fs");
var import_promises10 = require("node:fs/promises");
var import_node_path10 = __toESM(require("node:path"), 1);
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
    const key2 = JSON.stringify([project, file.dev, file.ino]);
    const group = this.groups.get(key2) ?? { file, paths: [] };
    group.paths.push(relative);
    this.groups.set(key2, group);
    return true;
  }
  /** Only after approval. Verify each distinct directory entry and read
   * from the pinned file. Bubblewrap only sees a private read-only copy,
   * never an untrusted source pathname or the shared inode itself. */
  async copy(root, group, index, signal) {
    const { file, paths: paths2 } = group;
    const names = /* @__PURE__ */ new Set();
    for (const relative of paths2) {
      signal.throwIfAborted();
      const directory = import_node_path10.default.dirname(import_node_path10.default.join(root, relative)), name = import_node_path10.default.basename(relative);
      const parent = await (0, import_promises10.open)(directory, import_node_fs4.constants.O_RDONLY | import_node_fs4.constants.O_DIRECTORY | import_node_fs4.constants.O_NOFOLLOW);
      try {
        const stats = await parent.stat(), pinned = "/proc/self/fd/" + parent.fd;
        if (!Number.isSafeInteger(stats.ino) || await (0, import_promises10.readlink)(pinned) !== directory || !same(file, await (0, import_promises10.lstat)(import_node_path10.default.join(pinned, name)))) return;
        names.add(JSON.stringify([stats.dev, stats.ino, name]));
      } finally {
        await parent.close();
      }
    }
    if (names.size !== file.nlink) return;
    const source3 = import_node_path10.default.join(root, paths2[0]);
    const handle = await (0, import_promises10.open)(source3, import_node_fs4.constants.O_RDONLY | import_node_fs4.constants.O_NOFOLLOW | import_node_fs4.constants.O_NONBLOCK);
    try {
      if (!same(file, await handle.stat()) || await (0, import_promises10.readlink)("/proc/self/fd/" + handle.fd) !== source3) return;
      const bytes = Buffer.alloc(file.size);
      for (let at = 0; at < bytes.length; ) {
        signal.throwIfAborted();
        const { bytesRead } = await handle.read(bytes, at, bytes.length - at, at);
        if (!bytesRead) return;
        at += bytesRead;
      }
      if (!same(file, await handle.stat()) || await (0, import_promises10.readlink)("/proc/self/fd/" + handle.fd) !== source3) return;
      this.stage ??= await (0, import_promises10.mkdtemp)("/tmp/yed1z-deps-");
      const snapshot2 = import_node_path10.default.join(this.stage, String(index));
      await (0, import_promises10.writeFile)(snapshot2, bytes, { flag: "wx", mode: file.mode & 64 ? 320 : 256, signal });
      return snapshot2;
    } finally {
      await handle.close();
    }
  }
  async mount(root, signal, approved, bind) {
    let readOnly = 0, masked = 0, index = 0;
    for (const group of this.groups.values()) {
      signal.throwIfAborted();
      const { file, paths: paths2 } = group;
      let source3;
      if (file.nlink === paths2.length && Number.isSafeInteger(file.ino) && file.size <= Math.min(maxFile, this.remaining) && paths2.some((p) => p.split("/").includes("node_modules")) && root !== "/" && root !== "/tmp") {
        this.remaining -= file.size;
        source3 = approved ? await this.copy(root, group, index++, signal).catch(() => {
          signal.throwIfAborted();
          return void 0;
        }) : "/tmp/yed1z-deps-XXXXXX/100000";
      }
      if (source3) readOnly += paths2.length;
      else masked += paths2.length;
      for (const relative of paths2) bind(source3 ?? "/dev/null", relative);
    }
    return readOnly || masked ? { readOnly, masked } : void 0;
  }
  async dispose() {
    if (this.stage) await (0, import_promises10.rm)(this.stage, { recursive: true, force: true });
  }
};

// src/execution/process-resources.ts
var import_node_crypto6 = require("node:crypto");
var import_node_child_process3 = require("node:child_process");
var import_node_util3 = require("node:util");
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
  const unit = "yed1z-command-" + (0, import_node_crypto6.randomUUID)() + ".scope", seconds = Math.ceil(timeoutMs / 1e3) + 5;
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
  const { stdout } = await (0, import_node_util3.promisify)(import_node_child_process3.execFile)("/usr/bin/systemctl", ["--user", ...args], {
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
function writePatch(path34, before, after) {
  const lines = (text) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const old = lines(before ?? ""), next = lines(after ?? ""), changes = changedRanges(old, next);
  const name = (prefix) => /[\s"\\]/.test(path34) ? JSON.stringify(prefix + path34) : prefix + path34;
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
  return { text: patch, truncated, path: path34 };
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
  for (const [path34, sha2562] of after) {
    const previous = before.get(path34);
    if (previous !== sha2562) changes.push({ path: path34, beforeSha256: previous ?? null, sha256: sha2562 });
  }
  for (const [path34, beforeSha256] of before) {
    if (!after.has(path34)) changes.push({ path: path34, beforeSha256, sha256: null });
  }
  return changes;
}
function previousTextSnapshot() {
  const texts = /* @__PURE__ */ new Map();
  let bytes = 0;
  return {
    texts,
    canRememberText: (path34, size2) => texts.size < 256 && size2 <= 128e3 && bytes + size2 <= 2e6 && !workbenchProtectedPath(path34),
    rememberText: (path34, content) => {
      if (content.includes(0)) return;
      try {
        const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(content);
        texts.set(path34, text);
        bytes += content.length;
      } catch {
      }
    }
  };
}
async function observedPatches(workspace10, previous, changes, observation2) {
  const evidence = [];
  for (const change of changes.slice(0, 8)) {
    if (!isFileObservation(change)) continue;
    const before = previous.get(change.path);
    if (change.beforeSha256 !== null && (before === void 0 || sha256(before) !== change.beforeSha256)) continue;
    let after;
    if (change.sha256 !== null) {
      try {
        after = await workspace10.read(change.path);
      } catch {
        workspace10.signal.throwIfAborted();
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
  const directory = await (0, import_promises11.mkdtemp)(import_node_path11.default.join((0, import_node_os5.tmpdir)(), "yed1z-mounts-"));
  const file = import_node_path11.default.join(directory, "args");
  let handle;
  try {
    await (0, import_promises11.writeFile)(file, args.join("\0") + "\0", { flag: "wx", mode: 384 });
    handle = await (0, import_promises11.open)(file, import_node_fs5.constants.O_RDONLY | import_node_fs5.constants.O_NOFOLLOW);
    await (0, import_promises11.rm)(directory, { recursive: true });
    return handle;
  } catch (error) {
    await handle?.close();
    await (0, import_promises11.rm)(directory, { recursive: true, force: true });
    throw error;
  }
}
async function commandSandboxAvailable(signal) {
  if (process.platform !== "linux") return false;
  let system, mountArgs, unit;
  try {
    const bwrap = await (0, import_promises11.lstat)("/usr/bin/bwrap");
    if (!bwrap.isFile() || bwrap.uid !== 0 || (bwrap.mode & 3090) !== 0) return false;
    const runtime = await nodeRuntime();
    if (!runtime) return false;
    system = await (0, import_promises11.open)("/usr", import_node_fs5.constants.O_RDONLY | import_node_fs5.constants.O_DIRECTORY);
    const marker = "yed1z-sandbox-" + (0, import_node_crypto7.randomUUID)();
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
var within = (root, file) => file === root || file.startsWith(root + import_node_path11.default.sep);
async function nodeRuntime() {
  const candidates = process.versions.electron ? (process.env.PATH ?? "").split(import_node_path11.default.delimiter).filter(import_node_path11.default.isAbsolute).map((folder) => import_node_path11.default.join(folder, "node")) : [process.execPath];
  for (const candidate of candidates) {
    const node = await (0, import_promises11.realpath)(candidate).catch(() => void 0);
    if (!node) continue;
    const entry = await (0, import_promises11.lstat)(node);
    if (!entry.isFile() || entry.nlink !== 1) continue;
    try {
      await (0, import_promises11.access)(node, import_node_fs5.constants.X_OK);
    } catch {
      continue;
    }
    const parent = import_node_path11.default.dirname(node);
    return { node, root: import_node_path11.default.basename(parent) === "bin" ? import_node_path11.default.dirname(parent) : parent };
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
  const candidates = import_node_path11.default.isAbsolute(executable) ? [executable] : executable.includes("/") ? [import_node_path11.default.resolve(root, executable)] : executable === "node" && runtime ? [runtime.node] : (process.env.PATH ?? "/usr/bin:/bin").split(import_node_path11.default.delimiter).filter(import_node_path11.default.isAbsolute).map((folder) => import_node_path11.default.join(folder, executable));
  for (const candidate of candidates) {
    const absolute = await (0, import_promises11.realpath)(candidate).catch(() => void 0);
    if (!absolute) continue;
    if (!within("/usr", absolute) && !(runtime && (absolute === runtime.node || within(import_node_path11.default.join(runtime.root, "lib/node_modules/npm"), absolute))) && !within(root, absolute)) continue;
    if (within(root, absolute) && commandPrivatePath(import_node_path11.default.relative(root, absolute))) continue;
    const entry = await (0, import_promises11.lstat)(absolute);
    if (!entry.isFile() || entry.nlink !== 1) continue;
    try {
      await (0, import_promises11.access)(absolute, import_node_fs5.constants.X_OK);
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
  const name = import_node_path11.default.basename(executable);
  const code = /^(?:python[\d.]*|bash|dash|sh|zsh)$/u.test(name) ? /^-[a-zA-Z]*c$/u : /^(?:node|nodejs|ruby|perl)$/u.test(name) ? /^(?:-[ep]|--eval|--print)$/u : void 0;
  return args.filter((arg, i) => arg && !arg.startsWith("-") && !/[\x00-\x1f\x7f]/u.test(arg) && !(i && code?.test(args[i - 1])) && Buffer.byteLength(arg) < 4096 && arg.split("/").every((part) => Buffer.byteLength(part) <= 255));
}
async function homeCommandDirectories(root, cwd, executable, args, narrow = false) {
  if (root !== (0, import_node_os5.homedir)() && !/^\/home\/[^/]+$/u.test(root)) return;
  const directories = /* @__PURE__ */ new Set();
  for (const candidate of [cwd, executable, ...pathArguments(executable, args)]) {
    const absolute = import_node_path11.default.resolve(cwd, candidate);
    if (!within(root, absolute) || absolute === root) continue;
    let directory = "";
    for (const child of import_node_path11.default.relative(root, absolute).split(import_node_path11.default.sep)) {
      if (commandPrivatePath(child)) break;
      const relative = import_node_path11.default.join(directory, child);
      const entry = await (0, import_promises11.lstat)(import_node_path11.default.join(root, relative)).catch((error) => {
        if (error.code === "ENOENT" || error.code === "ENAMETOOLONG") return;
        throw error;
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
    const stream = await (0, import_promises11.opendir)(import_node_path11.default.join("/proc/self/fd/" + fd, directory));
    for await (const entry of stream) {
      signal.throwIfAborted();
      assert(++entries2 <= 1e5, 409, "COMMAND_WORKSPACE_LIMIT", largeWorkspace);
      const relative = import_node_path11.default.posix.join(directory, entry.name), full = import_node_path11.default.join(root, relative);
      const info = await (0, import_promises11.lstat)(import_node_path11.default.join("/proc/self/fd/" + fd, relative));
      const unselectedDirectory = info.isDirectory() && selected && !selected.some((dir) => within(dir, relative) || within(relative, dir));
      const protectedPath2 = commandPrivatePath(relative);
      if (unselectedDirectory && !protectedPath2) hidden.add(relative);
      if (!protectedPath2 && info.isFile() && info.nlink > 1 && links.collect(relative, info)) continue;
      const privateEntry2 = unselectedDirectory || protectedPath2 || info.isFile() && info.nlink !== 1 || !info.isFile() && !info.isDirectory() && !info.isSymbolicLink();
      if (privateEntry2) {
        assert(!info.isSymbolicLink(), 409, "COMMAND_PRIVATE_LINK", "La cartella contiene un collegamento privato. Seleziona una sottocartella disgiunta.");
        const flags = info.isDirectory() ? ["--tmpfs", full, "--remount-ro", full] : ["--ro-bind", "/dev/null", full];
        mount(...flags);
      } else if (info.isDirectory()) queue.push(relative);
    }
  }
  const dependencyLinks = await links.mount(root, signal, !!approvedLinks, (source3, relative) => mount("--ro-bind", source3, import_node_path11.default.join(root, relative)));
  return { mounts: result2, hidden, dependencyLinks };
}
function commandView(root, cwd, args, directories, hidden) {
  const view = { hostProcessesVisible: false };
  if (!directories) return view;
  const maskedReferences = /* @__PURE__ */ new Set();
  for (const arg of args) {
    for (const match of arg.matchAll(/["'`]([^"'`\r\n]{1,4096})["'`]/gu)) {
      const absolute = import_node_path11.default.resolve(cwd, match[1]);
      if (!within(root, absolute)) continue;
      let relative = import_node_path11.default.relative(root, absolute);
      while (relative && relative !== ".") {
        if (hidden.has(relative)) {
          maskedReferences.add(relative);
          break;
        }
        relative = import_node_path11.default.dirname(relative);
      }
    }
  }
  return { ...view, homeDirectories: [...directories].sort(), maskedReferences: [...maskedReferences].sort() };
}
async function executeControlledCommand(request2, workspace10, op) {
  validateProposedProcess(op);
  if (!await commandSandboxAvailable(request2.signal)) throw unavailable();
  const cwd = await workspace10.resolve(op.cwd ?? ".");
  assert(!commandPrivatePath(cwd), 403, "COMMAND_DIRECTORY", "La directory contiene dati privati.");
  const root = workspace10.root, executable = await executablePath(op.executable, root), handles = [];
  request2.signal.throwIfAborted();
  if (!executable) return unavailableExecutable();
  const links = new DependencyLinks();
  try {
    for (const file of [root, cwd, executable]) handles.push(await (0, import_promises11.open)(file, import_node_fs5.constants.O_RDONLY | import_node_fs5.constants.O_NOFOLLOW | (file === executable ? 0 : import_node_fs5.constants.O_DIRECTORY)));
    const [rootHandle, cwdHandle, exeHandle] = handles;
    const rootIdentity = directoryIdentity(await rootHandle.stat()), cwdIdentity = directoryIdentity(await cwdHandle.stat());
    const exe = await exeHandle.stat(), exeIdentity = sha256(JSON.stringify([exe.dev, exe.ino, exe.size, exe.ctimeMs, exe.mtimeMs]));
    const check4 = async () => {
      request2.signal.throwIfAborted();
      await request2.assertWritable?.();
      assert(
        await (0, import_promises11.realpath)(root) === root && directoryIdentity(await (0, import_promises11.lstat)(root)) === rootIdentity && await (0, import_promises11.realpath)(cwd) === cwd && directoryIdentity(await (0, import_promises11.lstat)(cwd)) === cwdIdentity,
        409,
        "WORKSPACE_CHANGED",
        "La destinazione del terminale \xE8 cambiata. Seleziona di nuovo la cartella."
      );
      const current = await (0, import_promises11.lstat)(executable);
      assert(
        sha256(JSON.stringify([current.dev, current.ino, current.size, current.ctimeMs, current.mtimeMs])) === exeIdentity,
        409,
        "COMMAND_EXECUTABLE_CHANGED",
        "L\u2019eseguibile \xE8 cambiato dopo la proposta."
      );
    };
    await check4();
    let homeDirectories = await homeCommandDirectories(root, cwd, executable, op.args);
    let preview;
    try {
      preview = await masks(root, rootHandle.fd, request2.signal, homeDirectories).catch(async (error) => {
        if (!(error instanceof AppError && error.code === "COMMAND_WORKSPACE_LIMIT" && homeDirectories)) throw error;
        const narrow = await homeCommandDirectories(root, cwd, executable, op.args, true);
        if (!narrow || [...homeDirectories].every((directory) => narrow.has(directory))) throw error;
        const restricted = await masks(root, rootHandle.fd, request2.signal, narrow);
        homeDirectories = narrow;
        return restricted;
      });
    } catch (error) {
      if (request2.target.id.startsWith("editor:") || !(error instanceof AppError && error.code === "COMMAND_WORKSPACE_LIMIT")) throw error;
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
    await check4();
    const { mounts, hidden, dependencyLinks } = await masks(root, rootHandle.fd, request2.signal, homeDirectories, links);
    const runtime = await nodeRuntime();
    const runtimeArgs = ["--dir", "/runtime/bin"];
    if (runtime) runtimeArgs.push("--ro-bind", runtime.node, "/runtime/bin/node");
    let sandboxExecutable = executable;
    if (runtime?.node === executable) sandboxExecutable = "/runtime/bin/node";
    else if (runtime && !within("/usr", executable)) {
      const npm = import_node_path11.default.join(runtime.root, "lib/node_modules/npm");
      if (within(npm, executable)) {
        assert(await (0, import_promises11.realpath)(npm) === npm, 409, "COMMAND_EXECUTABLE", "Il runtime npm deve essere una directory installata, non un collegamento.");
        const mounted = "/runtime/lib/node_modules/npm";
        runtimeArgs.push("--ro-bind", npm, mounted);
        sandboxExecutable = import_node_path11.default.join(mounted, import_node_path11.default.relative(npm, executable));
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
    await check4();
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
    await check4();
    const after = before && await snapshot2();
    if (before && after) {
      const all = compareFileSnapshots(before, after), fileChanges = all.slice(0, 256);
      result2.changedFiles = fileChanges.map((change) => change.path);
      result2.data = { ...sandbox, fileChanges, ...all.length > 256 ? { fileChangesTruncated: true } : {} };
      result2.evidence.push(...await observedPatches(workspace10, previous.texts, fileChanges, {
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
  const home = (0, import_node_os6.homedir)();
  const entries2 = (process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin").split(import_node_path12.default.delimiter).filter(import_node_path12.default.isAbsolute);
  if (import_node_path12.default.isAbsolute(home) && !home.includes(import_node_path12.default.delimiter)) entries2.push(import_node_path12.default.join(home, ".local/bin"), import_node_path12.default.join(home, "bin"));
  return [...new Set(entries2)].join(import_node_path12.default.delimiter);
}
async function resolveCommand(name, cwd, search) {
  const choices = name.includes("/") ? [import_node_path12.default.resolve(cwd, name)] : search.split(import_node_path12.default.delimiter).filter(import_node_path12.default.isAbsolute).map((folder) => import_node_path12.default.join(folder, name));
  for (const candidate of choices) {
    try {
      const file = await (0, import_promises12.realpath)(candidate);
      if (!(await (0, import_promises12.lstat)(file)).isFile()) continue;
      await (0, import_promises12.access)(file, import_node_fs6.constants.X_OK);
      return { file, candidate };
    } catch {
    }
  }
}
async function identity(file) {
  const st = await (0, import_promises12.lstat)(file);
  return sha256(JSON.stringify([st.dev, st.ino, st.size, st.ctimeMs, st.mtimeMs]));
}
function cleanServerOutput(value2) {
  return visibleToolText(value2.replace(/\x1b\[[0-?]*[ -/]*[@-~]/gu, "").replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gu, "[redacted]").replace(/^[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/u, "[redacted]").replace(/(["'][\w.-]*(?:token|password|passwd|secret|private[_-]?key|api[_-]?key|auth(?:orization)?|credentials?|database_url)[\w.-]*["'][ \t]*:[ \t]*)"(?:[^"\\]|\\.)*"/giu, '$1"[redacted]"').replace(/^([ \t]*(?:export[ \t]+)?(?:[\w.-]*(?:token|password|passwd|secret|private[_-]?key|api[_-]?key|auth|credentials?|database_url)[\w.-]*|\/\/[^\n]*:_authToken|authorization)[ \t]*[:=]).*$/gimu, "$1[redacted]"));
}
async function snapshot(request2, root, cwd, expected) {
  const prefix = import_node_path12.default.relative(root, cwd);
  const hidden = (p) => workbenchProtectedPath(p) || p.split("/").some((part) => part.startsWith("."));
  if (hidden(prefix) || cwd === "/" || cwd === "/home" || request2.target.workspaceSubdirectoriesOnly && (request2.workspace ?? ".") === "." && !prefix) return;
  try {
    const home = await (0, import_promises12.realpath)((0, import_node_os6.homedir)());
    if (cwd === home || home.startsWith(cwd + "/") || await (0, import_promises12.realpath)(cwd) !== cwd || directoryIdentity(await (0, import_promises12.lstat)(cwd)) !== expected) return;
    const files = /* @__PURE__ */ new Map();
    const signal = AbortSignal.any([request2.signal, AbortSignal.timeout(450)]);
    await workspaceDigest(new Workspace(cwd, signal), files, {
      exclude: (name) => hidden(name) || import_node_path12.default.join(cwd, name) === request2.target.runnerStateDirectory
    });
    if (signal.aborted || await (0, import_promises12.realpath)(cwd) !== cwd || directoryIdentity(await (0, import_promises12.lstat)(cwd)) !== expected) return;
    return files;
  } catch {
    return;
  }
}
async function executeServerCommand(request2, workspace10, op) {
  validateProposedProcess(op);
  const binding = op.serverExecution, root = workspace10.root, relative = op.cwd ?? ".";
  assert(
    request2.target.kind === "local" && supportsServerCommand() && request2.operationId && request2.assertWritable && binding?.mode === "native-v1" && binding.path === root && binding.machineIdentity === await machineFingerprint(),
    403,
    "SERVER_COMMAND_SCOPE",
    "Terminale non disponibile per questa macchina o cartella."
  );
  assert(
    relative && !import_node_path12.default.isAbsolute(relative) && !relative.split("/").includes("..") && !/[\x00-\x1f\x7f]/u.test(relative),
    400,
    "COMMAND_DIRECTORY",
    "Usa una cartella di lavoro relativa alla chat."
  );
  const cwd = import_node_path12.default.resolve(root, relative);
  const journal = request2.target.runnerStateDirectory;
  if (journal) assert(cwd !== journal && !cwd.startsWith(journal + "/"), 403, "RUNNER_STATE_PROTECTED", "La cartella del registro \xE8 riservata.");
  const directory = await (0, import_promises12.lstat)(cwd);
  assert(directory.isDirectory() && await (0, import_promises12.realpath)(cwd) === cwd, 409, "COMMAND_DIRECTORY", "Seleziona una cartella reale.");
  const cwdIdentity = directoryIdentity(directory);
  const search = serverPath(), resolved = await resolveCommand(op.executable, cwd, search);
  if (!resolved) return unavailableExecutable();
  const exeIdentity = await identity(resolved.file), timeoutMs = processTimeout(op);
  const git4 = import_node_path12.default.basename(op.executable) === "git" && projectGit(op.args);
  const gitRoot = git4 && git4.directory ? import_node_path12.default.resolve(cwd, git4.directory) : void 0;
  const gitId = gitRoot && await (0, import_promises12.realpath)(gitRoot) === gitRoot ? directoryIdentity(await (0, import_promises12.lstat)(gitRoot)) : void 0;
  const check4 = async () => {
    request2.signal.throwIfAborted();
    assert(
      await (0, import_promises12.realpath)(root) === root && directoryIdentity(await (0, import_promises12.lstat)(root)) === binding.directoryIdentity && await (0, import_promises12.realpath)(cwd) === cwd && directoryIdentity(await (0, import_promises12.lstat)(cwd)) === cwdIdentity && (!gitId || await (0, import_promises12.realpath)(gitRoot) === gitRoot && directoryIdentity(await (0, import_promises12.lstat)(gitRoot)) === gitId) && await (0, import_promises12.realpath)(resolved.candidate) === resolved.file && await identity(resolved.file) === exeIdentity,
      409,
      "WORKSPACE_CHANGED",
      "La cartella o il programma \xE8 cambiato durante la preparazione."
    );
    await request2.assertWritable();
  };
  await check4();
  const digest5 = serverCommandDigest(request2, op);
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
    digest5
  ].join("\n");
  if (!await request2.approve({
    kind: "command",
    requiresExplicitApproval: true,
    title: "Esegui sul server \xB7 " + op.executable,
    detail,
    targetId: request2.target.id,
    workspace: request2.workspace ?? ".",
    digest: sha256(detail),
    serverCommandDigest: digest5,
    ...gitId && { verifiedGitDirectory: true }
  }))
    return { ok: false, denied: true, output: "Comando sul server non autorizzato.", evidence: [] };
  const scoped = await (0, import_promises12.lstat)("/run/user/" + process.getuid() + "/bus").then((s) => s.isSocket(), () => false) && await (0, import_promises12.access)("/usr/bin/systemd-run", import_node_fs6.constants.X_OK).then(() => true, () => false);
  const unit = "yed1z-command-" + (0, import_node_crypto8.randomUUID)() + ".scope";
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
    await check4();
    if (op.observeChanges) {
      before = await snapshot(request2, root, cwd, cwdIdentity);
      await check4();
    }
  } catch (error) {
    const code = error?.code;
    if (request2.signal.aborted || !["ENOENT", "ENOTDIR", "WORKSPACE_CHANGED"].includes(code ?? "")) throw error;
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
    const prefix2 = import_node_path12.default.relative(root, cwd);
    const all = compareFileSnapshots(before, after).map((change) => ({ ...change, path: import_node_path12.default.join(prefix2, change.path) }));
    let bytes = 0;
    const fileChanges = all.filter(isFileObservation).slice(0, 256).filter((change) => (bytes += Buffer.byteLength(change.path)) <= 128e3);
    result2.changedFiles = fileChanges.map((change) => change.path);
    result2.data = { ...data, fileChanges, ...(prefix2 || all.length > fileChanges.length) && { fileChangesTruncated: true } };
  }
  return result2;
}

// src/execution/download.ts
var import_promises15 = require("node:dns/promises");
var import_node_net3 = require("node:net");
var import_node_crypto10 = require("node:crypto");
var import_node_path14 = __toESM(require("node:path"), 1);
var import_node_fs8 = require("node:fs");
var import_promises16 = require("node:fs/promises");
var import_promises17 = __toESM(require("node:timers/promises"), 1);

// src/adapters/vendor/providers/transport.ts
var import_promises13 = require("node:dns/promises");
var import_node_http = require("node:http");
var import_node_https = require("node:https");
var import_node_net = require("node:net");
var import_node_stream = require("node:stream");
var import_node_zlib = require("node:zlib");
var DENIED_HOSTS = /* @__PURE__ */ new Set(["metadata.google.internal", "metadata", "instance-data", "metadata.tencentyun.com"]);
var resolveAll = (hostname7) => (0, import_promises13.lookup)(hostname7, { all: true, verbatim: true });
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
  const version = (0, import_node_net.isIP)(address);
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
  return (hostname7, options2, callback) => {
    const normalized = hostname7.toLowerCase().replace(/\.$/, "");
    let pending = cache.get(normalized);
    if (!pending) {
      pending = Promise.resolve().then(async () => {
        if (DENIED_HOSTS.has(normalized)) throw new Error("Reserved metadata hostname is not an inference endpoint.");
        const rows = await resolve(hostname7);
        if (!rows.length || rows.length > 128) throw new Error("Endpoint DNS returned no usable address set.");
        for (const row of rows) {
          assertAllowedAddress(row.address);
          if ((0, import_node_net.isIP)(row.address) !== row.family) throw new Error("Endpoint DNS returned an invalid address family.");
        }
        return rows.map((row) => ({ address: row.address, family: row.family }));
      });
      cache.set(normalized, pending);
    }
    void pending.then((rows) => {
      const family = options2.family === "IPv4" ? 4 : options2.family === "IPv6" ? 6 : options2.family;
      const selected = family ? rows.filter((row) => row.family === family) : rows;
      if (!selected.length) throw new Error("Endpoint has no address in the requested family.");
      if (options2.all) callback(null, selected);
      else callback(null, selected[0].address, selected[0].family);
    }).catch((error) => callback(error instanceof Error ? error : new Error("Endpoint DNS lookup failed."), "", 0));
  };
}
function pinnedFetch(input, init = {}, transport = {}) {
  const url = new URL(input);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return Promise.reject(new Error("Provider URL must use HTTP(S) without embedded credentials."));
  const hostname7 = url.hostname.replace(/^\[|\]$/g, "");
  try {
    if (DENIED_HOSTS.has(hostname7.toLowerCase().replace(/\.$/, ""))) throw new Error("Reserved metadata hostname is not an inference endpoint.");
    if ((0, import_node_net.isIP)(hostname7)) assertAllowedAddress(hostname7);
    init.signal?.throwIfAborted();
  } catch (error) {
    return Promise.reject(error);
  }
  return new Promise((resolve, reject) => {
    const headers = new Headers(init.headers);
    headers.set("host", url.host);
    headers.set("accept-encoding", "identity");
    headers.set("connection", "close");
    headers.delete("transfer-encoding");
    headers.set("content-length", String(Buffer.byteLength(init.body ?? "")));
    const options2 = {
      method: init.method ?? "GET",
      headers: Object.fromEntries(headers),
      agent: false,
      lookup: pinnedLookup(transport.resolve),
      signal: init.signal,
      ...url.protocol === "https:" ? {
        servername: (0, import_node_net.isIP)(hostname7) ? void 0 : hostname7,
        ...transport.ca ? { ca: transport.ca } : {},
        rejectUnauthorized: true
      } : {}
    };
    const request2 = (url.protocol === "https:" ? import_node_https.request : import_node_http.request)(url, options2, (response) => {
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
          const decompressor = encoding === "gzip" ? (0, import_node_zlib.createGunzip)() : encoding === "deflate" ? (0, import_node_zlib.createInflate)() : encoding === "br" ? (0, import_node_zlib.createBrotliDecompress)() : void 0;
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
          const body = import_node_stream.Readable.toWeb(stream, transport.boundedBody ? {
            strategy: { highWaterMark: 1024 * 1024, size: (chunk) => chunk.byteLength }
          } : void 0);
          resolve(new Response(body, { status, statusText: response.statusMessage, headers: responseHeaders }));
        }
      } catch (error) {
        response.destroy();
        reject(error);
      }
    });
    request2.on("error", reject);
    request2.end(init.body ?? "");
  });
}

// src/public-web-fetch.ts
var import_node_net2 = require("node:net");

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
var deniedV4 = new import_node_net2.BlockList();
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
var globalV6 = new import_node_net2.BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
var deniedV6 = new import_node_net2.BlockList();
for (const [network2, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]])
  deniedV6.addSubnet(network2, bits, "ipv6");
function isPublicDocumentAddress(address) {
  if (address.includes("%")) return false;
  const family = (0, import_node_net2.isIP)(address);
  return family === 4 ? !deniedV4.check(address, "ipv4") : family === 6 && globalV6.check(address, "ipv6") && !deniedV6.check(address, "ipv6");
}
function publicDocumentUrl(input) {
  const url = publicWebUrl(input);
  if (!url || url.protocol !== "https:" || (0, import_node_net2.isIP)(url.hostname.replace(/^\[|\]$/gu, ""))) return;
  const hostname7 = url.hostname.toLowerCase().replace(/\.$/u, "");
  if (/(?:^|\.)(?:localhost|local|internal|lan|home|home\.arpa)$/u.test(hostname7) || hostname7 === "metadata.tencentyun.com") return;
  if ([...url.searchParams.keys()].some((key2) => /(?:token|secret|password|credential|api[-_]?key|authorization|signature)$/iu.test(key2))) return;
  url.hash = "";
  return url;
}

// src/execution/file-inspection.ts
var import_node_crypto9 = require("node:crypto");
var import_node_fs7 = require("node:fs");
var import_promises14 = require("node:fs/promises");
var import_node_path13 = __toESM(require("node:path"), 1);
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
async function inspectFile(request2, workspace10, op) {
  if (op.sha256 !== void 0 && (typeof op.sha256 !== "string" || !digest2.test(op.sha256)))
    throw new Error("Expected SHA-256 must consist of 64 hexadecimal digits.");
  const signal = AbortSignal.any([request2.signal, AbortSignal.timeout(INSPECTION_DURATION_MS)]);
  const check4 = async () => {
    signal.throwIfAborted();
    await request2.assertReadable?.();
    signal.throwIfAborted();
  };
  await check4();
  const file = await workspace10.resolve(op.path);
  const projectRoot = workspace10.root.replace(/\/\.git\/yed1z-worktrees\/run_[a-f0-9]{32}$/u, "");
  if (workbenchProtectedPath(projectRoot) || workbenchProtectedPath(op.path) || file !== import_node_path13.default.resolve(workspace10.root, op.path))
    throw new Error("Protected workspace path.");
  const state = request2.target.runnerStateDirectory;
  if (state) {
    const journal = await (0, import_promises14.realpath)(state).catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return import_node_path13.default.resolve(state);
    });
    if (file === journal || file.startsWith(journal + import_node_path13.default.sep)) throw new Error("The persistent runner journal is private.");
  }
  const original = await (0, import_promises14.lstat)(file, { bigint: true });
  if (!original.isFile() || original.nlink !== 1n || original.size < 0n || original.size > BigInt(MAX_BYTES))
    throw new Error("Expected a regular file up to 256 GiB. Hard links are not allowed.");
  const bytes = Number(original.size);
  const handle = await (0, import_promises14.open)(file, import_node_fs7.constants.O_RDONLY | import_node_fs7.constants.O_NONBLOCK | (import_node_fs7.constants.O_NOFOLLOW ?? 0));
  try {
    unchanged(original, await handle.stat({ bigint: true }));
    const hash2 = (0, import_node_crypto9.createHash)("sha256"), buffer2 = Buffer.allocUnsafe(Math.min(bytes, 1024 ** 2));
    let offset = 0, nextProgress = 0;
    const progress = () => {
      request2.onEvent?.({ type: "execution", targetId: request2.target.id, kind: op.kind, message: `SHA-256 \xB7 ${offset} / ${bytes} byte` });
      nextProgress = performance.now() + 5e3;
      signal.throwIfAborted();
    };
    while (offset < bytes) {
      signal.throwIfAborted();
      if (performance.now() >= nextProgress) {
        if (offset > 0) await check4();
        unchanged(original, await handle.stat({ bigint: true }));
        progress();
      }
      const { bytesRead } = await handle.read(buffer2, 0, Math.min(buffer2.length, bytes - offset), offset);
      if (!bytesRead) throw new Error("File changed during SHA-256 verification.");
      hash2.update(buffer2.subarray(0, bytesRead));
      offset += bytesRead;
    }
    await check4();
    if (await workspaceRoot(request2.target.workspaceRoot, request2.workspace) !== workspace10.root || await workspace10.resolve(op.path) !== file) throw new Error("Workspace changed during SHA-256 verification.");
    unchanged(original, await (0, import_promises14.lstat)(file, { bigint: true }));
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
var MiB2 = 1024 ** 2;
var consecutiveRetries = 6;
var maxRetries = 128;
var temporaryStatuses = /* @__PURE__ */ new Set([408, 429, 500, 502, 503, 504]);
var hex = /^[a-f0-9]{64}$/u;
var DownloadError = class extends Error {
  name = "DownloadError";
};
function check(ok, message) {
  if (!ok) throw new DownloadError(message);
}
function coordinatorDownloads(target2) {
  return target2.kind === "local" && process.platform === "linux" && !target2.workspaceSubdirectoriesOnly && target2.workspaceDurableDownloads === true && !!target2.workspaceDownloadHosts?.length;
}
function downloadPolicy(target2) {
  const hosts = target2.workspaceDownloadHosts;
  check(
    Array.isArray(hosts) && hosts.length && hosts.length <= 32 && hosts.every((h) => typeof h === "string" && /^[a-z0-9.-]{3,253}$/u.test(h) && publicDocumentUrl("https://" + h)?.hostname === h),
    "Download non configurato per questa destinazione."
  );
  return sha256(JSON.stringify([target2.id, target2.workspaceRoot, [...hosts].sort()]));
}
function source(target2, raw, redirect = false) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new DownloadError("URL di download non valido.");
  }
  check(!url.username && !url.password && !url.port && url.protocol === "https:" && !url.hash && (redirect ? raw.length <= 16384 && publicDocumentUrl(url.origin) : !url.search && publicDocumentUrl(raw)) && target2.workspaceDownloadHosts?.includes(url.hostname), "Origine HTTPS non autorizzata per i download di questo server.");
  return url;
}
function checkDownload(target2, op) {
  check(op.policyDigest === downloadPolicy(target2), "Configurazione del download cambiata.");
  check(typeof op.url === "string" && typeof op.path === "string" && op.path.length <= 2048 && !/[\x00-\x1f\x7f]/u.test(op.url + op.path) && !op.path.split("/").some((s) => !s || s.startsWith(".")) && relativePath(op.path) === op.path && !workbenchProtectedPath(op.path), "Percorso di download non valido.");
  check(op.sha256 === void 0 || typeof op.sha256 === "string" && hex.test(op.sha256), "SHA-256 atteso non valido.");
  return source(target2, op.url);
}
function downloadApproval(target2, workspace10, op) {
  const detail = [
    "Server " + target2.id,
    "Cartella " + workspace10,
    "Origine " + op.url,
    "Nuovo file " + op.path,
    "SHA-256 " + (op.sha256 ?? "calcolato al termine"),
    "Massimo 256 GiB. Il file non verr\xE0 eseguito."
  ].join("\n");
  return { kind: "write", targetId: target2.id, workspace: workspace10, title: "Scarica " + op.path, detail, digest: sha256(detail) };
}
async function resolvePublic(host2) {
  const addresses = await (0, import_promises15.lookup)(host2, { all: true, verbatim: true });
  check(
    addresses.length && addresses.length <= 128 && addresses.every((a) => (0, import_node_net3.isIP)(a.address) === a.family && isPublicDocumentAddress(a.address)),
    "Il download richiede un indirizzo pubblico."
  );
  return addresses;
}
async function available(folder) {
  const disk = await (0, import_promises16.statfs)(folder).catch(() => {
    throw new DownloadError("Impossibile verificare lo spazio disponibile.");
  });
  return disk.bavail * disk.bsize - DOWNLOAD_FREE_RESERVE;
}
function retryDelay(response, failures2) {
  const backoff = 1e3 * 2 ** (failures2 - 1);
  if (!response || !temporaryStatuses.has(response.status)) return backoff;
  const after = response.headers.get("retry-after");
  if (!after) return backoff;
  const delay4 = /^\d+$/u.test(after) ? Number(after) * 1e3 : Date.parse(after) - Date.now();
  if (Number.isNaN(delay4)) return backoff;
  check(delay4 <= DOWNLOAD_DURATION_MS, "La fonte richiede di attendere oltre la durata massima del download. Nessun file pubblicato.");
  return Math.max(backoff, delay4);
}
async function transfer(request2, op, handle, folder, send = pinnedFetch, durable) {
  const hash2 = (0, import_node_crypto10.createHash)("sha256");
  const lifetime = AbortSignal.any([request2.signal, AbortSignal.timeout(DOWNLOAD_DURATION_MS)]);
  const progress = (message) => request2.onEvent?.({ type: "execution", targetId: request2.target.id, kind: "download", message });
  const buffer2 = Buffer.allocUnsafe(512 * 1024);
  let bytes = 0, expected = op.sha256, total, lastEvent = 0;
  let validator, validatorHash;
  let used = 0, written = 0, saved = 0;
  if (durable) {
    const prefix = durable.prefix;
    check(expected && prefix.bytes <= DOWNLOAD_MAX_BYTES && Number.isSafeInteger(prefix.bytes) && prefix.bytes >= 0 && (await handle.stat()).size >= prefix.bytes, "File parziale non valido.");
    while (bytes < prefix.bytes) {
      lifetime.throwIfAborted();
      const { bytesRead } = await handle.read(buffer2, 0, Math.min(buffer2.length, prefix.bytes - bytes), bytes);
      check(bytesRead > 0, "File parziale incompleto.");
      hash2.update(buffer2.subarray(0, bytesRead));
      bytes += bytesRead;
    }
    check(hash2.copy().digest("hex") === prefix.sha256, "Impronta del file parziale non valida.");
    await handle.truncate(bytes);
    written = saved = bytes;
    total = prefix.total;
    validatorHash = prefix.validatorHash;
    if (bytes && bytes === total) {
      check(prefix.sha256 === expected, "Impronta del file non valida.");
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
    const block2 = buffer2.subarray(0, used);
    await handle.writeFile(block2).catch(() => {
      throw new DownloadError("Scrittura sul disco non riuscita.");
    });
    hash2.update(block2);
    written += used;
    used = 0;
    if (durable && (!saved || written - saved >= 16 * MiB2)) await persist();
  };
  let retries = 0, failures2 = 0, checkpoint = 0, segments = 0, lastBytes = 0;
  for (; ; ) {
    lifetime.throwIfAborted();
    const idle = new AbortController();
    const signal = AbortSignal.any([lifetime, idle.signal]);
    const timer = setTimeout(() => idle.abort(), 9e4);
    let response;
    let delay4;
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
        check(hop < 5 && location, "Troppi reindirizzamenti o indirizzo mancante.");
        const linked = url.hostname === "huggingface.co" && response.headers.get("x-linked-etag")?.replace(/^"|"$/gu, "");
        if (linked && hex.test(linked)) {
          check(!expected || expected === linked, "SHA-256 della fonte diverso da quello richiesto.");
          expected = linked;
        }
        await response.body?.cancel();
        url = source(request2.target, new URL(location, url).href, true);
      }
      if (temporaryStatuses.has(response.status)) throw new Error("Temporary service error");
      check(response.status === (bytes ? 206 : 200) && response.body, "Download non riuscito (HTTP " + response.status + ").");
      const length = response.headers.get("content-length");
      check(length === null || /^\d+$/u.test(length), "Dimensione del download non valida.");
      const etag = response.headers.get("etag");
      let end;
      if (bytes) {
        const range = /^bytes (\d+)-(\d+)\/(\d+)$/u.exec(response.headers.get("content-range") ?? "");
        check(
          range && Number(range[1]) === bytes && (total === void 0 || total === Number(range[3])) && (!validatorHash || !!etag && sha256(etag) === validatorHash) && (!validator || validator.etag === etag && (validator.url === url.href || expected)),
          "La fonte \xE8 cambiata durante la ripresa."
        );
        total = Number(range[3]);
        end = Number(range[2]) + 1;
        check(
          end > bytes && end <= total && (length === null || Number(length) === end - bytes),
          "Intervallo di ripresa non valido. Nessun file pubblicato."
        );
      } else {
        end = total = length === null ? void 0 : Number(length);
        validator = etag && /^"[^"]+"$/u.test(etag) ? { url: url.href, etag } : void 0;
      }
      if (validator) validatorHash = sha256(validator.etag);
      const limit = Math.min(DOWNLOAD_MAX_BYTES, bytes - used + await available(folder));
      check(
        limit > bytes && (total === void 0 || Number.isSafeInteger(total) && total > 0 && total <= limit),
        "File troppo grande, vuoto o spazio insufficiente. Sono riservati 4 GiB liberi."
      );
      const reserveThrough = (end2) => {
        const through2 = total ?? Math.min(limit, Math.max(end2, bytes + 64 * MiB2));
        check(
          !durable?.reserve || durable.reserve(through2, written),
          "Spazio insufficiente per i trasferimenti simultanei. Sono riservati 4 GiB liberi."
        );
        return through2;
      };
      let through = reserveThrough(bytes);
      let nextSpaceCheck = bytes + 64 * MiB2;
      const reader = response.body.getReader();
      try {
        for (; ; ) {
          const { value: chunk, done } = await reader.read();
          if (done) break;
          timer.refresh();
          signal.throwIfAborted();
          check(bytes + chunk.byteLength <= (end ?? limit), "La risposta supera la dimensione consentita.");
          if (bytes + chunk.byteLength > through || bytes >= nextSpaceCheck) {
            through = reserveThrough(bytes + chunk.byteLength);
            const pending = used + Math.min((total ?? limit) - bytes, 64 * MiB2);
            check(await available(folder) >= pending, "Spazio insufficiente. Sono riservati 4 GiB liberi.");
            nextSpaceCheck = bytes + 64 * MiB2;
          }
          for (let offset = 0; offset < chunk.byteLength; ) {
            const length2 = Math.min(chunk.byteLength - offset, buffer2.length - used);
            buffer2.set(chunk.subarray(offset, offset + length2), used);
            used += length2;
            offset += length2;
            if (used === buffer2.length) await flush();
          }
          bytes += chunk.byteLength;
          if (durable && !saved) await flush();
          const now2 = Date.now();
          if (now2 - lastEvent >= 15e3) {
            const rate = lastEvent ? (bytes - lastBytes) * 1e3 / (now2 - lastEvent) / MiB2 : 0;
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
        check(++segments <= 128 + Math.floor(bytes / MiB2), "La fonte restituisce intervalli troppo piccoli. Nessun file pubblicato.");
        continue;
      }
      lifetime.throwIfAborted();
      await flush();
      if (durable) {
        total = bytes;
        await persist();
      }
      const digest5 = hash2.digest("hex");
      check(bytes > 0 && (!expected || digest5 === expected), "File vuoto o SHA-256 non corrispondente. Nessun file pubblicato.");
      return { bytes, sha256: digest5, verified: !!expected, beforeSha256: null };
    } catch (error) {
      if (error instanceof DownloadError) throw error;
      lifetime.throwIfAborted();
      check(!bytes || validator || expected, "Trasferimento interrotto senza una versione verificabile. Nessun file pubblicato.");
      if (bytes - checkpoint >= MiB2) {
        failures2 = 0;
        checkpoint = bytes;
      }
      check(
        ++failures2 <= consecutiveRetries && ++retries <= maxRetries,
        "Trasferimento interrotto" + (response && temporaryStatuses.has(response.status) ? " (HTTP " + response.status + ")" : "") + ". Tentativi di ripresa esauriti. Nessun file pubblicato."
      );
      delay4 = retryDelay(response, failures2);
    } finally {
      clearTimeout(timer);
      await response?.body?.cancel().catch(() => {
      });
    }
    progress("Download " + op.path + " \xB7 nuovo tentativo tra " + Math.ceil(delay4 / 1e3) + " s \xB7 " + bytes + " byte ricevuti");
    await import_promises17.default.setTimeout(delay4, void 0, { signal: lifetime });
  }
}
async function executeDownload(request2, workspace10, op, send = pinnedFetch) {
  const startedAt = (/* @__PURE__ */ new Date()).toISOString();
  const relative = request2.workspace ?? ".";
  let publishing = false, cleanupFailed = false;
  let releaseStage;
  try {
    checkDownload(request2.target, op);
    check(process.platform === "linux" && request2.target.kind === "local" && request2.operationId && request2.assertWritable && (relative === "." ? coordinatorDownloads(request2.target) && !!request2.downloadScope && op.path.includes("/") : import_node_path14.default.posix.normalize(relative) !== "." && !workbenchProtectedPath(relative)), "Scegli una sottocartella autorizzata sul server Linux.");
    const parent = import_node_path14.default.dirname(op.path);
    const folder = await workspace10.resolve(parent);
    const directory = await (0, import_promises16.open)(folder, import_node_fs8.constants.O_DIRECTORY | import_node_fs8.constants.O_NOFOLLOW | import_node_fs8.constants.O_RDONLY);
    try {
      const identity2 = directoryIdentity(await directory.stat());
      const pinned = "/proc/self/fd/" + directory.fd;
      const destination = import_node_path14.default.join(pinned, import_node_path14.default.basename(op.path));
      const validate = async (allowExisting = false) => {
        request2.signal.throwIfAborted();
        await request2.assertWritable();
        check(directoryIdentity(await (0, import_promises16.lstat)(await workspace10.resolve(parent))) === identity2, "Cartella di destinazione cambiata.");
        if (request2.downloadScope && !request2.target.workspaceSubdirectoriesOnly && request2.target.workspaceDurableDownloads) {
          const external = await (0, import_promises16.lstat)(destination + ".part").catch((e) => {
            if (e.code !== "ENOENT") throw e;
          });
          check(!external, "Esiste un parziale esterno .part. Controlla la crescita dei byte e la fonte prima di procedere. Nessun trasferimento duplicato.");
        }
        const existing2 = await (0, import_promises16.lstat)(destination).catch((e) => {
          if (e.code !== "ENOENT") throw e;
          return void 0;
        });
        check(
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
          workspace10,
          { kind: "hash-file", path: op.path, sha256: op.sha256 }
        );
        check(seen.matches && seen.bytes > 0, "File gi\xE0 presente con contenuto diverso. Nessuna sovrascrittura.");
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
      const temp = stage?.file ?? import_node_path14.default.join(pinned, ".yed1z-download-" + (0, import_node_crypto10.randomUUID)());
      const handle = stage ? await (0, import_promises16.open)(temp, import_node_fs8.constants.O_RDONLY | import_node_fs8.constants.O_NOFOLLOW | import_node_fs8.constants.O_NONBLOCK) : await (0, import_promises16.open)(temp, "wx", 384);
      try {
        const initial = await handle.stat();
        if (stage) {
          check(initial.isFile() && initial.nlink === 1 && initial.size === stage.bytes && stage.bytes > 0 && stage.bytes <= DOWNLOAD_MAX_BYTES, "Parziale modificato.");
          const hash2 = (0, import_node_crypto10.createHash)("sha256");
          request2.signal.throwIfAborted();
          for await (const chunk of handle.createReadStream({ signal: request2.signal, autoClose: false, highWaterMark: MiB2, end: stage.bytes - 1 }))
            hash2.update(chunk);
          check(hash2.digest("hex") === op.sha256, "Impronta del file su disco non valida.");
          await stage.confirm();
        }
        const data = stage ? { bytes: stage.bytes, sha256: op.sha256, verified: true, beforeSha256: null } : await transfer(request2, op, handle, pinned, send);
        await handle.sync();
        await validate();
        const stat4 = await handle.stat(), entry = await (0, import_promises16.lstat)(temp);
        check(
          stat4.ino === entry.ino && stat4.dev === entry.dev && stat4.nlink === 1 && stat4.size === data.bytes && (!stage || initial.ctimeMs === stat4.ctimeMs && initial.mtimeMs === stat4.mtimeMs),
          "File temporaneo cambiato durante il download."
        );
        request2.signal.throwIfAborted();
        publishing = true;
        if (stage) stage.publish(destination);
        else await (0, import_promises16.link)(temp, destination);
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
        if (!stage || publishing) await (0, import_promises16.unlink)(temp).catch((error) => {
          if (error.code !== "ENOENT") {
            cleanupFailed = true;
            throw new Error("Pulizia del download temporaneo non confermata.");
          }
        });
      }
    } finally {
      await directory.close().catch(() => {
      });
    }
  } catch (error) {
    if (cleanupFailed || publishing && error?.code !== "EEXIST") throw error;
    const output2 = request2.signal.aborted ? "Download interrotto prima della pubblicazione. Nessun file creato." : error instanceof DownloadError || error?.name === "DownloadStageError" ? error.message : error?.code === "ENOENT" ? "Crea prima la cartella di destinazione." : "Download non riuscito. Verifica percorso, permessi e spazio libero.";
    return { ok: false, output: output2, evidence: [] };
  } finally {
    releaseStage?.();
  }
}

// src/execution/worktree.ts
var import_node_crypto11 = require("node:crypto");
var import_promises18 = require("node:fs/promises");
var import_node_path15 = __toESM(require("node:path"), 1);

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
    await (0, import_promises18.lstat)(file);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}
async function repositoryIdentity(directory, signal) {
  const commonDir = (await gitOutput(directory, ["rev-parse", "--path-format=absolute", "--git-common-dir"], signal)).trim();
  return sha256(await (0, import_promises18.realpath)(commonDir));
}
function worktreePath(sourceWorkspace = ".", runId) {
  assert(/^run_[a-f0-9]{32}$/u.test(runId), 400, "WORKTREE", "Identificatore del worktree non valido.");
  return import_node_path15.default.posix.join(sourceWorkspace, ".git", WORKTREE_DIRECTORY, runId);
}
async function identifyWorktree(target2, sourceWorkspace, runId, signal) {
  assert(target2.kind === "local", 409, "WORKTREE_TARGET", "I worktree gestiti richiedono un target Git locale.");
  const source3 = await workspaceRoot(target2.workspaceRoot, sourceWorkspace);
  const top = (await gitOutput(source3, ["rev-parse", "--show-toplevel"], signal)).trim();
  assert(await (0, import_promises18.realpath)(top) === source3, 409, "WORKTREE_ROOT", "Per un worktree usa la radice di un repository Git.");
  const commonDir = (await gitOutput(source3, ["rev-parse", "--path-format=absolute", "--git-common-dir"], signal)).trim();
  assert(await (0, import_promises18.realpath)(commonDir) === import_node_path15.default.join(source3, ".git"), 409, "WORKTREE_ROOT", "Seleziona il checkout Git principale con metadata locali.");
  const baseCommit = (await gitOutput(source3, ["rev-parse", "--verify", "HEAD"], signal)).trim();
  assert(GIT_ID.test(baseCommit), 409, "WORKTREE_BASE", "Il repository richiede un commit di partenza.");
  const ref = await git(source3, ["symbolic-ref", "--quiet", "HEAD"], signal);
  const sourceRef = ref.ok && ref.output.trim().startsWith("refs/heads/") ? ref.output.trim() : void 0;
  return { workspace: worktreePath(sourceWorkspace, runId), baseCommit, sourceRef, sourceRepository: await repositoryIdentity(source3, signal), state: "preparing", createdAt: now() };
}
async function ensureWorktree(target2, sourceWorkspace, info, runId, signal) {
  assert(info.workspace === worktreePath(sourceWorkspace, runId) && info.state !== "removed", 409, "WORKTREE", "Il worktree della missione non \xE8 disponibile.");
  const source3 = await workspaceRoot(target2.workspaceRoot, sourceWorkspace);
  assert(await repositoryIdentity(source3, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il repository di origine \xE8 cambiato.");
  const root = await (0, import_promises18.realpath)(target2.workspaceRoot);
  const parent = import_node_path15.default.dirname(import_node_path15.default.join(root, info.workspace));
  await (0, import_promises18.mkdir)(parent, { mode: 448, recursive: true });
  assert(await (0, import_promises18.realpath)(parent) === parent, 409, "WORKTREE", "La directory dei worktree deve essere locale e senza collegamenti simbolici.");
  const checkout = import_node_path15.default.join(root, info.workspace);
  if (!await hasPath(checkout)) {
    assert(info.state === "preparing", 409, "WORKTREE_MISSING", "Il worktree \xE8 stato spostato o rimosso. Recuperalo prima di riprendere.");
    await gitOutput(source3, ["worktree", "add", "--detach", "--", checkout, info.baseCommit], signal);
  }
  assert(await (0, import_promises18.realpath)(checkout) === checkout && await repositoryIdentity(checkout, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il percorso del worktree non corrisponde al repository di origine.");
}
async function createCandidate(target2, info, runId, signal) {
  const suffix = worktreePath(".", runId);
  assert(info.workspace === suffix || info.workspace.endsWith("/" + suffix), 409, "WORKTREE", "Percorso del worktree non valido.");
  const checkout = await workspaceRoot(target2.workspaceRoot, info.workspace);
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
async function inspectWorktreeEffect(target2, sourceWorkspace, info, runId, kind, signal) {
  assert(target2.kind === "local" && info.candidateCommit && GIT_ID.test(info.candidateCommit) && info.workspace === worktreePath(sourceWorkspace, runId), 409, "WORKTREE", "Candidato Git non valido.");
  const source3 = await workspaceRoot(target2.workspaceRoot, sourceWorkspace);
  assert(await repositoryIdentity(source3, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il repository di origine \xE8 cambiato.");
  const branch = candidateBranch(runId, info.candidateCommit);
  const ref = await git(source3, ["rev-parse", "--verify", "--quiet", branch], signal);
  signal.throwIfAborted();
  const absent = ref.exitCode === 1 && !ref.output.trim() && !ref.timedOut && !ref.cancelled;
  const matches2 = ref.ok && ref.output.trim() === info.candidateCommit;
  assert(matches2 || kind === "promotion" && absent, 409, "WORKTREE_CONFLICT", "Il riferimento di consegna non permette di confermare l\u2019esito.");
  if (kind === "promotion") return { applied: matches2, branch, evidence: matches2 ? `${branch} = ${info.candidateCommit}` : `Riferimento assente: ${branch}` };
  const checkout = import_node_path15.default.join(await (0, import_promises18.realpath)(target2.workspaceRoot), info.workspace);
  const listing = await gitOutput(source3, ["worktree", "list", "--porcelain", "-z"], signal);
  const registered = listing.split("\0").includes("worktree " + checkout);
  const present = await hasPath(checkout);
  assert(registered === present, 409, "WORKTREE_CONFLICT", "Il registro Git e il filesystem riportano stati diversi per il worktree.");
  if (present) assert(await (0, import_promises18.realpath)(checkout) === checkout && await repositoryIdentity(checkout, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il worktree di lavoro \xE8 cambiato.");
  return { applied: !present, branch, evidence: `Worktree ${info.workspace}: ${present ? "presente e registrato" : "assente dal filesystem e dal registro Git"}; ${branch} = ${info.candidateCommit}` };
}
async function promoteCandidate(target2, sourceWorkspace, info, runId, signal) {
  assert(info.candidateCommit && GIT_ID.test(info.candidateCommit) && info.workspace === worktreePath(sourceWorkspace, runId), 409, "WORKTREE", "Nessun commit candidato per questa missione.");
  const source3 = await workspaceRoot(target2.workspaceRoot, sourceWorkspace);
  assert(await repositoryIdentity(source3, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il repository di origine \xE8 cambiato.");
  const branch = candidateBranch(runId, info.candidateCommit);
  const prior = await git(source3, ["rev-parse", "--verify", "--quiet", branch], signal);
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
  const result2 = await git(source3, ["update-ref", "--stdin"], signal, command);
  signal.throwIfAborted();
  assert(result2.ok, 409, "WORKTREE_DRIFT", "La base Git \xE8 avanzata o il branch di consegna \xE8 gi\xE0 occupato. Il checkout di origine non \xE8 stato modificato.");
  return branch;
}
async function promotedSource(target2, sourceWorkspace, info, signal) {
  assert(info.promotedRef && info.candidateCommit, 409, "WORKTREE_PROMOTION", "La consegna Git non \xE8 stata promossa.");
  const source3 = await workspaceRoot(target2.workspaceRoot, sourceWorkspace);
  assert(await repositoryIdentity(source3, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il repository di origine \xE8 cambiato.");
  const promoted = await git(source3, ["rev-parse", "--verify", "--quiet", info.promotedRef], signal);
  assert(promoted.ok && promoted.output.trim() === info.candidateCommit, 409, "WORKTREE_PROMOTION", "Il riferimento promosso non identifica pi\xF9 la consegna.");
  return source3;
}
async function removeWorktree(target2, sourceWorkspace, info, runId, signal) {
  assert(info.workspace === worktreePath(sourceWorkspace, runId) && info.promotedRef && info.candidateCommit, 409, "WORKTREE", "La pulizia richiede una consegna promossa.");
  const source3 = await promotedSource(target2, sourceWorkspace, info, signal);
  const checkout = import_node_path15.default.join(await (0, import_promises18.realpath)(target2.workspaceRoot), info.workspace);
  if (!await hasPath(checkout)) return;
  assert(await (0, import_promises18.realpath)(checkout) === checkout && await repositoryIdentity(checkout, signal) === info.sourceRepository, 409, "WORKTREE_REPOSITORY", "Il worktree di lavoro \xE8 cambiato.");
  const status = await gitOutput(checkout, ["status", "--porcelain=v1", "--untracked-files=all", "--ignored=matching"], signal);
  assert(!status.trim(), 409, "WORKTREE_DIRTY", "Il worktree contiene modifiche o file aggiuntivi. Rivedili prima della pulizia.");
  await gitOutput(source3, ["worktree", "remove", "--", checkout], signal, "WORKTREE_DIRTY");
}
async function inspectReleaseTree(target2, info, profile, signal) {
  const commit = info.candidateCommit;
  assert(target2.kind === "local" && commit && GIT_ID.test(commit), 409, "RC_WORKTREE", "Serve un candidato Git verificabile.");
  const directory = await workspaceRoot(target2.workspaceRoot, info.workspace);
  assert(await repositoryIdentity(directory, signal) === info.sourceRepository, 409, "RC_REPOSITORY", "Il repository candidato \xE8 cambiato.");
  const paths2 = [.../* @__PURE__ */ new Set([...profile.modules.map((m) => m.path), ...profile.reviewPaths])];
  const objects = /* @__PURE__ */ new Map();
  for (const file of paths2) {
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
  const critical = /* @__PURE__ */ new Map(), workspace10 = new Workspace(directory, signal);
  for (const file of profile.reviewPaths) {
    const obj = objects.get(file);
    assert(obj?.objectType === "blob", 409, "RC_REVIEW_PATH", "File critico assente dal candidato: " + file);
    const bytes = await workspace10.readOutput(file);
    assert(bytes.length <= 5e5 && !bytes.includes(0), 409, "RC_REVIEW_PATH", "La revisione del sorgente richiede un file di testo entro 500 KB.");
    const gitHash = (0, import_node_crypto11.createHash)(obj.objectId.length === 40 ? "sha1" : "sha256").update("blob " + bytes.length + "\0").update(bytes).digest("hex");
    assert(gitHash === obj.objectId, 409, "RC_REVIEW_CHANGED", "I byte del file critico differiscono dal commit candidato: " + file);
    critical.set(file, sha256(bytes));
  }
  return { modules, critical };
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
async function prepareTaskWorktree(target2, sourceWorkspace, common, taskId, signal) {
  assert(target2.kind === "local" && /^task_[a-f0-9]{32}$/u.test(taskId), 409, "TASK_WORKTREE", "Il coding parallelo richiede un target Git locale e un ID del coordinator.");
  const checkout = await workspaceRoot(target2.workspaceRoot, common.workspace);
  assert(await repositoryIdentity(checkout, signal) === common.sourceRepository, 409, "TASK_REPOSITORY", "Il repository del candidato comune \xE8 cambiato.");
  assert(!await output(checkout, ["status", "--porcelain=v1", "--untracked-files=all"], signal), 409, "TASK_INTEGRATION_DIRTY", "Il candidato comune deve essere pulito prima di isolare nuovi writer.");
  const baseCommit = await output(checkout, ["rev-parse", "--verify", "HEAD"], signal);
  assert(objectId.test(baseCommit) && [common.baseCommit, common.candidateCommit].includes(baseCommit), 409, "TASK_BASE_CHANGED", "La base comune \xE8 cambiata fuori dal coordinator.");
  const managedId = "run_" + taskId.slice("task_".length);
  const info = await identifyWorktree(target2, sourceWorkspace, managedId, signal);
  assert(info.sourceRepository === common.sourceRepository, 409, "TASK_REPOSITORY", "Il writer deve usare il repository della missione.");
  assert(info.baseCommit === common.baseCommit, 409, "TASK_BASE_CHANGED", "Il checkout di origine \xE8 avanzato: prepara una nuova missione sulla base corrente.");
  info.baseCommit = baseCommit;
  await ensureWorktree(target2, sourceWorkspace, info, managedId, signal);
  return { ...info, managedId, state: "active", resource: await canonicalWorkspaceResource(target2, info.workspace) };
}
async function captureTaskCandidate(target2, info, signal) {
  const candidate = await createCandidate(target2, info, info.managedId, signal);
  return { ...info, candidateCommit: candidate.commit, candidateRef: candidate.ref, changedFiles: candidate.files };
}
async function integrateTaskCandidate(target2, common, task, taskId, signal) {
  assert(target2.kind === "local" && task.sourceRepository === common.sourceRepository && task.candidateCommit && objectId.test(task.candidateCommit), 409, "TASK_CANDIDATE", "Candidato del writer non valido.");
  const checkout = await workspaceRoot(target2.workspaceRoot, common.workspace);
  assert(await repositoryIdentity(checkout, signal) === common.sourceRepository, 409, "TASK_REPOSITORY", "Il repository del candidato comune \xE8 cambiato.");
  const expected = common.candidateCommit ?? common.baseCommit;
  const head = await output(checkout, ["rev-parse", "--verify", "HEAD"], signal);
  assert(head === expected, 409, "TASK_BASE_CHANGED", "La base comune \xE8 cambiata: integrazione rifiutata.");
  assert(!await output(checkout, ["status", "--porcelain=v1", "--untracked-files=all"], signal), 409, "TASK_INTEGRATION_DIRTY", "Modifiche esterne nel candidato comune: integrazione rifiutata.");
  const receipt3 = {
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
    receipt3.detail = merge.output.slice(0, 12e3);
    return receipt3;
  }
  assert(merge.ok && !merge.truncated, 409, "TASK_INTEGRATION_UNSUPPORTED", "Il target non supporta l\u2019integrazione Git controllata. Mantieni i writer seriali.");
  const tree = merge.output.split("\n")[0].trim();
  assert(objectId.test(tree), 409, "TASK_CANDIDATE", "Git non ha restituito un albero di integrazione valido.");
  const commit = await output(checkout, ["commit-tree", tree, "-p", head, "-p", task.candidateCommit, "-m", `yed1z integrate ${taskId}`], signal);
  assert(objectId.test(commit), 409, "TASK_CANDIDATE", "Identit\xE0 del candidato integrato non valida.");
  assert(await output(checkout, ["rev-parse", "--verify", "HEAD"], signal) === head, 409, "TASK_BASE_CHANGED", "La base \xE8 avanzata durante la preparazione dell\u2019integrazione.");
  let changed3 = false;
  try {
    changed3 = true;
    await output(checkout, ["read-tree", "-u", "-m", head, commit], signal);
    await output(checkout, ["update-ref", "--no-deref", "HEAD", commit, head], signal);
  } catch (error) {
    if (changed3) throw new AppError(409, "EXECUTION_UNCERTAIN", "Integrazione interrotta: riconcilia il candidato comune prima di continuare. " + String(error));
    throw error;
  }
  return { ...receipt3, state: "integrated", integratedCommit: commit, detail: `Integrato ${task.candidateCommit} in ${commit}; revisione e test comuni ancora necessari.` };
}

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

// src/execution/worktree-operation.ts
var isWorktreeOperation = (operation) => operation.kind.startsWith("worktree-");
async function executeWorktreeOperation(request2, operation) {
  const { target: target2, signal } = request2;
  const workspace10 = request2.workspace ?? ".";
  const idPattern = /^run_[a-f0-9]{32}$/u;
  const commit = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u;
  const validate = (info, runId, source3) => {
    assert(info && typeof info.workspace === "string" && commit.test(info.baseCommit) && (!info.candidateCommit || commit.test(info.candidateCommit)) && /^[a-f0-9]{64}$/u.test(info.sourceRepository) && idPattern.test(runId), 400, "WORKTREE", "Identit\xE0 del worktree non valida.");
    if (source3 !== void 0) assert(worktreePath(source3, runId) === info.workspace, 409, "WORKTREE", "Worktree esterno al repository della missione.");
    else assert(info.workspace === workspace10 && (workspace10 === worktreePath(".", runId) || workspace10.endsWith("/" + worktreePath(".", runId))), 409, "WORKTREE", "Worktree esterno al perimetro del runner.");
  };
  const dispatch = async () => {
    switch (operation.kind) {
      case "worktree-identify":
        return identifyWorktree(target2, workspace10, operation.runId, signal);
      case "worktree-prepare":
      case "worktree-promote":
      case "worktree-remove":
      case "worktree-promoted-source":
      case "worktree-inspect-effect": {
        const { info, runId } = operation;
        validate(info, runId, workspace10);
        if (operation.kind === "worktree-prepare") return ensureWorktree(target2, workspace10, info, runId, signal);
        if (operation.kind === "worktree-promote") return promoteCandidate(target2, workspace10, info, runId, signal);
        if (operation.kind === "worktree-remove") return removeWorktree(target2, workspace10, info, runId, signal);
        if (operation.kind === "worktree-promoted-source") return promotedSource(target2, workspace10, info, signal);
        assert(operation.kind === "worktree-inspect-effect" && ["promotion", "cleanup"].includes(operation.effect), 400, "WORKTREE", "Tipo di verifica del worktree non valido.");
        return inspectWorktreeEffect(target2, workspace10, info, runId, operation.effect, signal);
      }
      case "worktree-candidate":
      case "worktree-release-tree": {
        validate(operation.info, operation.runId);
        if (operation.kind === "worktree-candidate") return createCandidate(target2, operation.info, operation.runId, signal);
        assert(Array.isArray(operation.profile?.reviewPaths) && operation.profile.reviewPaths.length <= 64 && Array.isArray(operation.profile?.modules) && operation.profile.modules.length <= 64, 400, "WORKTREE", "Profilo di revisione non valido.");
        const observed = await inspectReleaseTree(target2, operation.info, operation.profile, signal);
        return { ...observed, critical: [...observed.critical] };
      }
      case "worktree-prepare-writer":
        validate(operation.common, operation.runId, workspace10);
        return prepareTaskWorktree(target2, workspace10, operation.common, operation.taskId, signal);
      case "worktree-capture-writer":
        validate(operation.info, operation.info?.managedId);
        return captureTaskCandidate(target2, operation.info, signal);
      case "worktree-integrate-writer": {
        validate(operation.common, operation.runId);
        assert(/^task_[a-f0-9]{32}$/u.test(operation.taskId) && operation.task?.managedId === "run_" + operation.taskId.slice(5) && commit.test(operation.task.baseCommit), 400, "WORKTREE", "Identit\xE0 del writer non valida.");
        return integrateTaskCandidate(target2, operation.common, operation.task, operation.taskId, signal);
      }
      default:
        throw new AppError(400, "WORKTREE", "Operazione Git del workspace sconosciuta.");
    }
  };
  if (isWorkspaceMutation(operation.kind)) await request2.assertWritable?.();
  const data = await gitProcessRecorder.run(request2.recordProcess, dispatch);
  return { ok: true, output: "Operazione Git del workspace completata.", data, evidence: [] };
}

// src/execution/infrastructure.ts
var import_node_path17 = __toESM(require("node:path"), 1);
var import_promises22 = require("node:fs/promises");
var import_node_util5 = require("node:util");

// src/execution/infra-probes.ts
var import_node_child_process5 = __toESM(require("node:child_process"), 1);
var import_node_fs9 = __toESM(require("node:fs"), 1);
var import_node_os8 = __toESM(require("node:os"), 1);
init_local_telemetry();

// src/execution/infra-rpc.ts
var import_node_http2 = require("node:http");
var import_promises20 = require("node:timers/promises");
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
    const req = (0, import_node_http2.request)({
      host: "127.0.0.1",
      port,
      path: "/",
      method: "POST",
      agent: false,
      signal,
      maxHeaderSize: 8192,
      headers: { "Content-Type": "application/json", Accept: "application/json" }
    }, resolve);
    req.once("error", (error) => reject(["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT"].includes(error.code ?? "") ? new Unavailable() : invalid()));
    req.once("upgrade", (_, socket) => {
      socket.destroy();
      reject(invalid());
    });
    req.end(JSON.stringify({ jsonrpc: "2.0", id, method, params: [] }));
  });
  const chunks = [];
  let size2 = 0;
  try {
    if (response.statusCode && response.statusCode >= 400 && response.statusCode < 600) throw new Unavailable();
    if (response.statusCode !== 200 || response.headers["content-encoding"]) throw invalid();
    for await (const chunk of response) {
      size2 += chunk.length;
      if (size2 > 16 * 1024) throw invalid();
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
async function collectRpcHealth(target2, signal) {
  const { port, chainId: expectedChainId } = target2;
  if (!Number.isInteger(port) || port < 1 || port > 65535 || expectedChainId !== void 0 && (!Number.isSafeInteger(expectedChainId) || expectedChainId < 0)) throw new Error("Invalid RPC registration.");
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(6e3)]);
  const unavailable2 = {};
  async function optional(method, id, parse) {
    const attempt = AbortSignal.any([deadline, AbortSignal.timeout(1200)]);
    try {
      return parse(await call(port, method, id, attempt));
    } catch (error) {
      deadline.throwIfAborted();
      if (!(error instanceof Unavailable) && !attempt.aborted) throw error;
      unavailable2[method] = error instanceof Unavailable ? error.reason : "timeout";
      return null;
    }
  }
  try {
    const chainId = quantity(await call(port, "eth_chainId", 1, deadline));
    const firstBlock = quantity(await call(port, "eth_blockNumber", 2, deadline));
    const start = performance.now();
    const syncing = await optional("eth_syncing", 3, syncProgress);
    const peerCount = await optional("net_peerCount", 4, quantity);
    await (0, import_promises20.setTimeout)(Math.max(0, 1200 - (performance.now() - start)), void 0, { signal: deadline });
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
var import_node_crypto12 = require("node:crypto");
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
function check2(condition) {
  if (!condition) throw Object.assign(new Error("Configurazione o richiesta di infrastruttura non autorizzata."), { code: "INFRA_POLICY", effectDispatched: false });
}
function fields(value2, allowed) {
  check2(value2 && typeof value2 === "object" && !Array.isArray(value2) && Object.getPrototypeOf(value2) === Object.prototype);
  check2(Object.keys(value2).every((key2) => allowed.includes(key2)));
}
function entries(value2) {
  if (value2 === void 0) return [];
  check2(value2 && typeof value2 === "object" && !Array.isArray(value2) && Object.getPrototypeOf(value2) === Object.prototype);
  const list = Object.entries(value2);
  check2(list.length <= 64 && list.every(([key2]) => alias.test(key2) && !Object.hasOwn(Object.prototype, key2)));
  return list;
}
function validateInfrastructurePolicy(policy) {
  fields(policy, ["readers", "services", "rpc", "files"]);
  for (const [, reads] of entries(policy.readers))
    check2(Array.isArray(reads) && reads.length <= infrastructureReads.length && reads.every((read) => infrastructureReads.includes(read)));
  const units = /* @__PURE__ */ new Set();
  for (const [, service] of entries(policy.services)) {
    fields(service, ["unit", "user", "restart", "automatic"]);
    check2(typeof service.unit === "string" && serviceUnit.test(service.unit) && !service.unit.includes("..") && !service.unit.includes("@."));
    for (const flag of [service.user, service.restart, service.automatic]) check2(flag === void 0 || typeof flag === "boolean");
    check2(!service.automatic || service.restart === true);
    const id = String(!!service.user) + "/" + service.unit;
    check2(!units.has(id));
    units.add(id);
  }
  for (const [, endpoint2] of entries(policy.rpc)) {
    fields(endpoint2, ["port", "chainId"]);
    check2(Number.isInteger(endpoint2.port) && endpoint2.port > 0 && endpoint2.port <= 65535);
    check2(endpoint2.chainId === void 0 || Number.isSafeInteger(endpoint2.chainId) && endpoint2.chainId > 0);
  }
  for (const [, file] of entries(policy.files)) {
    fields(file, ["path", "sha256"]);
    check2(typeof file.sha256 === "string" && /^[a-f0-9]{64}$/u.test(file.sha256));
    check2(typeof file.path === "string" && file.path.length <= 1024 && /^\/(?:etc|srv|opt|mnt|var\/lib|usr\/local\/etc|home)\/[A-Za-z0-9_.\/-]+$/u.test(file.path) && file.path.split("/").slice(1).every((segment) => alias.test(segment) && !/(?:secret|token|password|credential|shadow|passwd|private|keytab|\.key$|\.pem$)/iu.test(segment)));
  }
}
function infrastructurePolicyDigest(policy) {
  if (policy === void 0) return "";
  validateInfrastructurePolicy(policy);
  return (0, import_node_crypto12.createHash)("sha256").update(JSON.stringify(policy, (_, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((key2) => [key2, v[key2]])) : v)).digest("hex");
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
  check2(policy);
  validateInfrastructurePolicy(policy);
  const restart = operation.kind === "restart-service";
  fields(operation, restart ? ["kind", "resource"] : ["kind", "tool", "resource"]);
  check2(restart || operation.kind === "inspect-infrastructure" && infrastructureReads.includes(operation.tool));
  const resources = resourceNames(policy, restart ? "service_restart" : operation.tool);
  check2(resources ? typeof operation.resource === "string" && resources.includes(operation.resource) : operation.resource === void 0);
  return policy;
}

// src/execution/infra-probes.ts
async function run(binary, args, signal) {
  signal.throwIfAborted();
  if (process.platform !== "linux") throw new Error("Linux diagnostic unavailable.");
  const env9 = { PATH: "/usr/bin:/bin", LC_ALL: "C" };
  if (args.includes("--user") && process.getuid) env9.XDG_RUNTIME_DIR = "/run/user/" + process.getuid();
  return new Promise((resolve, reject) => {
    import_node_child_process5.default.execFile("/usr/bin/" + binary, args, {
      cwd: "/",
      env: env9,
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
  const cpu = import_node_os8.default.cpus(), gpus = [...amd, ...nvidia2];
  return {
    os: { platform: import_node_os8.default.platform(), release: import_node_os8.default.release().slice(0, 96), arch: import_node_os8.default.arch() },
    uptimeSeconds: Math.floor(import_node_os8.default.uptime()),
    cpu: { model: cpu[0]?.model.slice(0, 120), logicalCores: cpu.length, loadAverage: import_node_os8.default.loadavg() },
    memory: { totalBytes: import_node_os8.default.totalmem(), freeBytes: import_node_os8.default.freemem() },
    gpus,
    gpuSensorAvailable: gpus.length > 0
  };
}
function localMounts(table) {
  const mounts = /* @__PURE__ */ new Map();
  for (const line of table.split("\n")) {
    const [record2, fields2] = line.split(" - ", 2);
    const point = record2.split(" ", 6)[4], type = fields2?.split(" ", 1)[0];
    if (!/^(?:ext[234]|xfs|btrfs|zfs|f2fs|vfat|exfat|ntfs3)$/u.test(type)) continue;
    if (!/^\/(?:home|var|boot|usr|opt|data|storage|(?:mnt|srv)(?:\/[A-Za-z0-9][A-Za-z0-9_-]{0,62})?)$/u.test(point)) continue;
    if (!/(secret|private|credential|token|key|password)/iu.test(point)) mounts.set(point, type);
  }
  return mounts;
}
async function usage(path34) {
  const { blocks, bsize, bfree, bavail } = await import_node_fs9.default.promises.statfs(path34);
  return { totalBytes: blocks * bsize, usedBytes: (blocks - bfree) * bsize, availableBytes: bavail * bsize };
}
async function diskUsage(root, signal) {
  const [system, workspace10] = await Promise.all([usage("/"), usage(root)]);
  let table = "", truncated = false;
  signal.throwIfAborted();
  try {
    for await (const chunk of import_node_fs9.default.createReadStream("/proc/self/mountinfo", { signal, encoding: "utf8" })) {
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
  return { root: system, workspace: workspace10, mounts, scope: "selectedLocalMounts", truncated: truncated || points.length > mounts.length };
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
  const addresses = import_node_os8.default.networkInterfaces();
  const links = await import_node_fs9.default.promises.readdir("/sys/class/net").catch(() => []);
  const names = [.../* @__PURE__ */ new Set([...Object.keys(addresses), ...links])];
  const selected = names.filter((name) => /^[\w][\w.:@-]{0,31}$/u.test(name)).slice(0, 32);
  const interfaces = await Promise.all(selected.map(async (name) => {
    const rows = Object.hasOwn(addresses, name) ? addresses[name] ?? [] : [];
    const state = (await import_node_fs9.default.promises.readFile("/sys/class/net/" + name + "/operstate", { encoding: "utf8", signal }).catch(() => "")).trim();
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
  } catch (error) {
    signal.throwIfAborted();
    const code = error?.code;
    if (code === "ENOENT") return { engine: "docker", available: false, containers: null, reason: "docker_cli_missing" };
    if (typeof code === "number" && code !== 0) {
      const missing = await import_node_fs9.default.promises.stat(socket).then(() => false, (err) => err.code === "ENOENT");
      if (missing) return { engine: "docker", available: false, containers: null, reason: "docker_socket_missing" };
    }
    throw error;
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
    const key2 = typeof priority === "string" && /^[0-7]$/u.test(priority) ? priorities[Number(priority)] : "unknown";
    counts[key2] = (counts[key2] ?? 0) + 1;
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
var import_node_fs10 = require("node:fs");
var import_promises21 = require("node:fs/promises");
var import_node_crypto13 = require("node:crypto");
async function readInfrastructureFile(resource, policy, signal) {
  requireInfrastructureOperation({ kind: "inspect-infrastructure", tool: "infra_read_file", resource }, policy);
  const file = policy.files[resource];
  signal.throwIfAborted();
  try {
    if (await (0, import_promises21.realpath)(file.path) !== file.path) throw new Error();
    const handle = await (0, import_promises21.open)(file.path, import_node_fs10.constants.O_RDONLY | import_node_fs10.constants.O_NOFOLLOW | import_node_fs10.constants.O_NONBLOCK);
    try {
      const stat4 = await handle.stat();
      const limit = 16 * 1024;
      if (!stat4.isFile() || stat4.nlink !== 1 || stat4.size > limit || await (0, import_promises21.realpath)("/proc/self/fd/" + handle.fd) !== file.path) throw new Error();
      const bytes = Buffer.alloc(limit + 1);
      const { bytesRead } = await handle.read(bytes);
      if (bytesRead !== stat4.size) throw new Error();
      const body = bytes.subarray(0, bytesRead);
      if ((0, import_node_crypto13.createHash)("sha256").update(body).digest("hex") !== file.sha256) throw new Error();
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
function infrastructureAgreement(target2) {
  const policy = infrastructurePolicyDigest(target2.infrastructure);
  if (!policy || !target2.id || !target2.nodeId || !import_node_path17.default.isAbsolute(target2.workspaceRoot))
    throw Object.assign(new Error("Infrastructure policy unavailable on this target."), { code: "INFRA_POLICY", effectDispatched: false });
  return sha256(JSON.stringify([target2.id, target2.nodeId, target2.workspaceRoot, target2.infrastructureServerId, policy]));
}
function restartApproval({ target: target2, workspace: workspace10 = "." }, operation) {
  const service = requireInfrastructureOperation(operation, target2.infrastructure).services[operation.resource];
  const detail = [
    `Target: ${target2.id}`,
    `Workspace: ${JSON.stringify(workspace10)}`,
    `Service: ${operation.resource}`,
    `Restart: ${service.unit} (${service.user ? "user" : "system"})`
  ].join("\n");
  return {
    kind: "command",
    title: `Riavvia servizio \xB7 ${operation.resource}`,
    detail,
    digest: sha256(detail),
    targetId: target2.id,
    workspace: workspace10,
    ...service.automatic === true ? {} : { requiresExplicitApproval: true }
  };
}
function receipt({ target: target2, workspace: workspace10 = ".", operationId }, operation, startedAt, finishedAt, observation2, process2) {
  const restart = operation.kind === "restart-service";
  const denied2 = restart && !process2;
  const uncertain = process2 && (process2.exitCode !== 0 || process2.timedOut || process2.cancelled);
  const data = restart ? { service: operation.resource, status: denied2 ? "denied" : uncertain ? "uncertain" : "restarted" } : observation2;
  const output2 = JSON.stringify(data);
  if (!data || typeof data !== "object" || Array.isArray(data) || Buffer.byteLength(output2) > maxOutput)
    throw new Error("Invalid or oversized infrastructure observation.");
  if (!restart && operation.tool === "infra_read_file") {
    const { text } = data;
    const file = target2.infrastructure?.files?.[operation.resource];
    if (typeof text !== "string" || sha256(text) !== file?.sha256 || !(0, import_node_util5.isDeepStrictEqual)(data, { resource: operation.resource, text, verified: true }))
      throw new Error("Infrastructure file receipt does not match the authorized version.");
  }
  const evidence = {
    kind: restart ? "command" : operation.tool,
    targetId: target2.id,
    workspace: workspace10,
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
async function verifiedWorkspace({ target: target2, workspace: workspace10 }) {
  try {
    const root = await workspaceRoot(target2.workspaceRoot, workspace10);
    if (target2.runnerStateDirectory) {
      const journal = await (0, import_promises22.realpath)(target2.runnerStateDirectory).catch(() => import_node_path17.default.resolve(target2.runnerStateDirectory));
      if (root === journal || root.startsWith(journal + import_node_path17.default.sep)) throw new Error();
    }
    return root;
  } catch {
    throw new Error("Infrastructure workspace unavailable.");
  }
}
async function executeInfrastructure(request2, operation) {
  const { target: target2, signal } = request2;
  signal.throwIfAborted();
  const policy = requireInfrastructureOperation(operation, target2.infrastructure);
  const binding = infrastructureAgreement(target2);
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
    if (binding !== infrastructureAgreement(target2)) throw new Error("Infrastructure policy changed during observation.");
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
  if (root !== await verifiedWorkspace(request2) || binding !== infrastructureAgreement(target2) || !(0, import_node_util5.isDeepStrictEqual)(approval2, restartApproval(request2, operation))) throw new Error("Service restart authorization changed.");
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

// src/execution/remote-git.ts
var import_promises24 = require("node:fs/promises");
var import_node_os9 = require("node:os");
var import_node_path19 = __toESM(require("node:path"), 1);

// src/execution/git-workspace.ts
var import_node_child_process6 = require("node:child_process");
var import_promises23 = require("node:fs/promises");
var import_node_path18 = __toESM(require("node:path"), 1);
var sha = /^[a-f0-9]{40,64}$/u;
async function git3(cwd, args, options2) {
  options2.signal.throwIfAborted();
  const auth = options2.auth;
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
    const gated = !!options2.onStart;
    const child = (0, import_node_child_process6.spawn)(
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
        GIT_ALLOW_PROTOCOL: options2.network ? "https:http" : "file",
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
    options2.signal.addEventListener("abort", stop, { once: true });
    const clean = () => {
      clearTimeout(timer);
      options2.signal.removeEventListener("abort", stop);
    };
    const gate = child.stdio[3];
    gate.on("error", () => {
    });
    child.once("spawn", () => {
      try {
        if (options2.signal.aborted || !child.pid) {
          gate.end();
          stop();
          return;
        }
        options2.onStart?.(child.pid);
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
        if (child.pid) options2.onClose?.(child.pid);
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
  const opts = { signal }, dot = await (0, import_promises23.lstat)(import_node_path18.default.join(root, ".git")).catch(() => void 0);
  if (!dot) return (await (0, import_promises23.readdir)(root)).length ? { state: "unavailable", reason: "not-repository" } : { state: "empty" };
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
  const temp = await (0, import_promises24.mkdtemp)(import_node_path19.default.join((0, import_node_os9.tmpdir)(), "yed1z-git-account-"));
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
    await (0, import_promises24.rm)(temp, { recursive: true, force: true });
  }
}

// src/execution/local.ts
var import_promises26 = require("node:fs/promises");
var import_node_path21 = __toESM(require("node:path"), 1);

// src/execution/artifacts.ts
var import_node_crypto14 = require("node:crypto");
var import_node_fs11 = require("node:fs");
var import_promises25 = require("node:fs/promises");
var import_node_path20 = __toESM(require("node:path"), 1);
var import_node_os10 = __toESM(require("node:os"), 1);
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
    for (const name of (await (0, import_promises25.readdir)(directory)).sort()) {
      signal.throwIfAborted();
      const absolute = import_node_path20.default.join(directory, name), relative = import_node_path20.default.relative(root, absolute).split(import_node_path20.default.sep).join("/");
      if (excluded(relative)) continue;
      if (entries2.length >= 3e4) throw new Error("Artifact exceeds the 30,000 entry limit.");
      const before = await (0, import_promises25.lstat)(absolute), copied = destination ? import_node_path20.default.join(destination, relative) : void 0;
      if (before.isSymbolicLink()) throw new Error(`Artifact contains a symbolic link (${relative}); materialize its intended content before verification.`);
      if (before.isDirectory()) {
        entries2.push({ path: relative, kind: "directory" });
        if (copied) await (0, import_promises25.mkdir)(copied, { mode: 448 });
        await visit(absolute, depth + 1);
        continue;
      }
      if (!before.isFile()) throw new Error(`Artifact contains an unsupported entry (${relative}).`);
      bytes += before.size;
      if (bytes > 512 * 1024 * 1024) throw new Error("Artifact exceeds the 512 MiB snapshot limit.");
      const source3 = await (0, import_promises25.open)(absolute, import_node_fs11.constants.O_RDONLY | (import_node_fs11.constants.O_NOFOLLOW ?? 0));
      const output2 = copied ? await (0, import_promises25.open)(copied, import_node_fs11.constants.O_CREAT | import_node_fs11.constants.O_EXCL | import_node_fs11.constants.O_WRONLY, 384) : void 0;
      try {
        const opened = await source3.stat();
        if (!opened.isFile() || opened.ino !== before.ino || opened.dev !== before.dev) throw new Error("Artifact changed while opening a file.");
        const digest6 = (0, import_node_crypto14.createHash)("sha256");
        let readBytes = 0;
        if (before.size) {
          signal.throwIfAborted();
          for await (const raw of source3.createReadStream({ autoClose: false, signal, end: before.size - 1 })) {
            const chunk = raw;
            digest6.update(chunk);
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
        const after = await (0, import_promises25.lstat)(absolute), descriptor = await source3.stat();
        if (readBytes !== before.size || after.ino !== before.ino || after.dev !== before.dev || after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs || descriptor.ctimeMs !== before.ctimeMs || after.mode !== before.mode) {
          throw new Error("Artifact changed while its immutable snapshot was being prepared. Reverify.");
        }
        entries2.push({ path: relative, kind: "file", sha256: digest6.digest("hex"), bytes: readBytes, executable: before.mode & 73 });
        if (output2) {
          await output2.sync();
          await output2.chmod(292 | before.mode & 73);
        }
      } finally {
        await source3.close();
        await output2?.close();
      }
    }
  }
  await visit(root, 0);
  const digest5 = (0, import_node_crypto14.createHash)("sha256").update(JSON.stringify({ schema: 1, entries: entries2 })).digest("hex");
  return { schema: 1, digest: digest5, entries: entries2, bytes };
}
async function artifactManifest(root, signal) {
  return collect(root, signal);
}
async function stageArtifact(root, signal) {
  const parent = await (0, import_promises25.mkdtemp)(import_node_path20.default.join(import_node_os10.default.tmpdir(), "yed1z-artifact-"));
  await (0, import_promises25.chmod)(parent, 448);
  const stagedRoot = import_node_path20.default.join(parent, "content"), manifestPath = import_node_path20.default.join(parent, "manifest.json");
  await (0, import_promises25.mkdir)(stagedRoot, { mode: 448 });
  const dispose = async () => {
    async function thaw(directory) {
      await (0, import_promises25.chmod)(directory, 448);
      for (const entry of await (0, import_promises25.readdir)(directory, { withFileTypes: true })) if (entry.isDirectory()) await thaw(import_node_path20.default.join(directory, entry.name));
    }
    await thaw(parent).catch(() => {
    });
    await (0, import_promises25.rm)(parent, { recursive: true, force: true });
  };
  try {
    const manifest = await collect(root, signal, stagedRoot);
    await (0, import_promises25.writeFile)(manifestPath, JSON.stringify(manifest, null, 2) + "\n", { flag: "wx", mode: 256 });
    for (const entry of manifest.entries.filter((entry2) => entry2.kind === "directory").reverse()) await (0, import_promises25.chmod)(import_node_path20.default.join(stagedRoot, entry.path), 365);
    await (0, import_promises25.chmod)(stagedRoot, 365);
    return { root: stagedRoot, manifestPath, manifest, dispose };
  } catch (error) {
    await dispose();
    throw error;
  }
}

// src/execution/local.ts
function recipe(request2, id) {
  const value2 = request2.target.commands.find((item) => item.id === id);
  if (!value2) throw new Error("Command recipe is not configured for this target.");
  return value2;
}
function recipeDigest(target2, kind, recipeId) {
  const command = (key2) => {
    const value2 = target2.commands.find((item) => item.id === key2);
    if (!value2) throw new Error("Command recipe is not configured for this target.");
    return [value2.id, value2.argv, value2.cwd ?? ".", value2.timeoutMs ?? 9e4, value2.verification === true];
  };
  if (kind === "verify") return sha256(JSON.stringify([target2.id, target2.workspaceRoot, command(recipeId)]));
  const deployment = target2.deployments?.find((item) => item.id === recipeId);
  if (!deployment) throw new Error("Deployment recipe is not configured for this target.");
  const health = deployment.health;
  return sha256(JSON.stringify([target2.id, target2.workspaceRoot, deployment.id, deployment.verify.map(command), deployment.steps.map(command), deployment.rollback?.map(command) ?? [], health.url, health.expectedStatus ?? 200, health.expectedText, health.timeoutMs ?? 5e3, health.attempts ?? 3, deployment.artifact, health.version]));
}
async function runRecipe(request2, workspace10, command, artifactEnvironment) {
  await request2.assertWritable?.();
  let cwd;
  if (artifactEnvironment) {
    const relative = command.cwd ?? ".";
    if (import_node_path21.default.isAbsolute(relative) || relative.includes("\\") || relative.includes("\0") || relative.split("/").includes("..")) throw new Error("Deployment cwd must stay inside the artifact snapshot.");
    cwd = await (0, import_promises26.realpath)(import_node_path21.default.resolve(workspace10.root, relative));
    if (cwd !== workspace10.root && !cwd.startsWith(workspace10.root + import_node_path21.default.sep) || !(await (0, import_promises26.lstat)(cwd)).isDirectory()) throw new Error("Deployment cwd is outside the artifact snapshot.");
  } else cwd = await workspace10.resolve(command.cwd ?? ".");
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
  const matches2 = [];
  let omitted = 0;
  for (const file of typeof scope === "string" ? [scope] : scope.files) {
    request2.signal.throwIfAborted();
    const scan2 = lineMatches(query, 101 - matches2.length);
    try {
      await read(file, scan2.consume);
    } catch (error) {
      request2.signal.throwIfAborted();
      if (typeof scope === "string") throw error;
      omitted++;
      continue;
    }
    for (const hit of scan2.finish()) matches2.push(file + ":" + hit.line + ": " + hit.text);
    if (matches2.length > 100) break;
  }
  request2.signal.throwIfAborted();
  await request2.assertReadable?.();
  const truncated = typeof scope !== "string" && scope.truncated || omitted > 0 || matches2.length > 100;
  const rows = matches2.slice(0, 100);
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
async function revision(workspace10) {
  const git4 = await runProcess(["git", "rev-parse", "--verify", "HEAD"], { cwd: workspace10.root, signal: workspace10.signal, timeoutMs: 3e3 }).catch(() => void 0);
  const gitCommit = git4?.ok && /^[0-9a-f]{40,64}$/u.test(git4.output.trim()) ? git4.output.trim() : void 0;
  const digest5 = sha256(JSON.stringify([gitCommit, await workspaceDigest(workspace10)]));
  return { digest: digest5, gitCommit, artifactDigest: (await artifactManifest(workspace10.root, workspace10.signal)).digest };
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
      const supported2 = request2.target.kind === "local" && supportsServerCommand();
      return result(
        request2,
        startedAt,
        supported2 ? "Server user session available." : "Native server execution unavailable.",
        { nativeServer: supported2 }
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
    if (!import_node_path21.default.isAbsolute(request2.target.workspaceRoot)) throw new Error("Configured workspace root must be absolute.");
    const base = await (0, import_promises26.realpath)(request2.target.workspaceRoot);
    if (!(await (0, import_promises26.lstat)(base)).isDirectory()) throw new Error("Configured workspace root must already be a directory.");
    const relative = request2.workspace ?? ".", guard2 = new Workspace(base, request2.signal), destination = await guard2.resolve(relative, true);
    const sameParent = async () => {
      if (op.parentIdentity === void 0) return true;
      if (relative === "." || !/^[a-f0-9]{64}$/u.test(op.parentIdentity)) return false;
      const parent = await guard2.resolve(import_node_path21.default.dirname(relative)).then((folder) => (0, import_promises26.lstat)(folder)).catch(() => void 0);
      return !!parent?.isDirectory() && directoryIdentity(parent) === op.parentIdentity;
    };
    const changed3 = () => ({ ok: false, output: "The parent folder changed. Reload the folder picker.", evidence: [] });
    if (!await sameParent()) return changed3();
    let exists = false;
    try {
      const entry = await (0, import_promises26.lstat)(destination);
      if (!entry.isDirectory()) throw new Error("Project workspace is not a directory.");
      exists = true;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (exists) return result(request2, startedAt, "Workspace already available.", { targetId: request2.target.id, workspace: relative, created: false });
    const detail = `Target: ${request2.target.id}
Create project workspace: ${relative}
The operator-configured parent must already exist.`;
    if (!await approval(request2, "write", `Prepare workspace ${relative}`, detail)) return denied();
    if (!await sameParent()) return changed3();
    await guard2.resolve(relative, true);
    await (0, import_promises26.mkdir)(destination, { recursive: op.parentIdentity === void 0, mode: 448 });
    await guard2.resolve(relative);
    return result(request2, startedAt, "Project workspace prepared.", { targetId: request2.target.id, workspace: relative, created: true });
  }
  const root = await workspaceRoot(request2.target.workspaceRoot, request2.workspace), workspace10 = new Workspace(root, request2.signal);
  if (op.kind === "hash-file") {
    const data = await inspectFile(request2, workspace10, op);
    return { ...result(request2, startedAt, JSON.stringify(data), data), ok: data.matches !== false };
  }
  if (op.kind === "download") return executeDownload(request2, workspace10, op);
  if (op.kind === "process") return op.serverExecution ? executeServerCommand(request2, workspace10, op) : executeControlledCommand(request2, workspace10, op);
  if (op.kind === "inspect-terminal") {
    await request2.assertReadable?.();
    request2.signal.throwIfAborted();
    if (workbenchProtectedPath(root)) throw new Error("The workspace contains protected data.");
    if (op.inspection !== "directory" && op.inspection !== "disk-space") throw new Error("Workspace inspection is not supported.");
    const disk = op.inspection === "disk-space";
    if (process.platform !== "win32") {
      for (const bin of ["/usr/bin", "/bin"]) {
        const argv = disk ? [`${bin}/df`, "-h", "."] : [`${bin}/pwd`];
        const observed2 = await runProcess(argv, { cwd: root, signal: request2.signal, timeoutMs: 5e3 }).catch((error) => {
          if (error.code !== "ENOENT") throw error;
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
    const filesystem = disk ? await (0, import_promises26.statfs)(root, { bigint: true }) : void 0;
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
    const data = await revision(workspace10);
    return result(request2, startedAt, `Workspace SHA256 ${data.digest}`, data);
  }
  if (op.kind === "list") {
    const data = await workspace10.list(op.directory);
    return result(request2, startedAt, data.files.join("\n") + (data.truncated ? "\n[bounded listing truncated]" : ""), data);
  }
  if (op.kind === "read-output") {
    try {
      const bytes = await workspace10.readOutput(op.path);
      const sha3 = sha256(bytes);
      if (op.raw) return result(request2, startedAt, "Delivery file read.", { encoding: "base64", content: bytes.toString("base64"), sha256: sha3 });
      const content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
      if (content.includes("\0") || bytes.length > MAX_FILE_BYTES) throw new Error("This coordinator supports text delivery only.");
      return result(request2, startedAt, "Delivery file read.", { content, sha256: sha3 });
    } catch (error) {
      if (error.code === "ENOENT") return result(request2, startedAt, "Delivery file absent.", { missing: true });
      throw error;
    }
  }
  if (op.kind === "read") {
    const start = op.startLine ?? 1, end = op.endLine ?? start + 299;
    const { data, text } = await workspace10.readLines(op.path, start, end, op.startLine !== void 0 || op.endLine !== void 0);
    const description = start > data.totalLines ? "Requested line " + start + " is past the end of the file (" + data.totalLines + " lines)." : "lines " + start + "-" + data.lastLine + " / " + data.totalLines + (data.completeLines ? "" : " [Text truncated. Request fewer lines or use search_files for a long line.]");
    const output2 = "SHA256 " + data.sha256 + " \xB7 " + description + "\n" + text;
    return result(request2, startedAt, output2, data);
  }
  if (op.kind === "search" || op.kind === "search-workbench-text") {
    if (typeof op.query !== "string" || !op.query || op.query.length > 2e3) throw new Error("Search requires 1\u20132000 literal characters.");
    await request2.assertReadable?.();
    const directory = op.kind === "search" ? op.directory : op.path;
    const journal = request2.target.runnerStateDirectory && import_node_path21.default.resolve(request2.target.runnerStateDirectory);
    const excluded2 = op.kind === "search" ? void 0 : (relative) => {
      const location = import_node_path21.default.resolve(root, relative);
      return workbenchProtectedPath(relative) || !!journal && (location === journal || location.startsWith(journal + import_node_path21.default.sep));
    };
    if (excluded2 && (workbenchProtectedPath(root) || excluded2(directory ?? "."))) throw new Error("Protected workspace path.");
    const scope = directory && directory !== "." ? await (0, import_promises26.lstat)(await workspace10.resolve(directory)) : void 0;
    if (scope && !scope.isDirectory() && !scope.isFile()) throw new Error("Search requires a directory or a regular text file.");
    const singleFile = scope?.isFile() && directory ? import_node_path21.default.posix.normalize(directory) : void 0;
    return searchText(request2, startedAt, op.query, singleFile ?? await workspace10.list(directory, excluded2), (file, consume) => workspace10.scanText(file, !!singleFile, consume));
  }
  if (op.kind === "create-directory") {
    let destination;
    let parent;
    try {
      destination = await workspace10.resolve(op.path, true);
      if (destination === root) throw new Error("Choose a directory below the workspace root.");
      parent = await (0, import_promises26.lstat)(await workspace10.resolve(import_node_path21.default.dirname(op.path)));
      if (!parent.isDirectory()) throw new Error("The parent directory must already exist.");
      const current = await (0, import_promises26.lstat)(destination).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
      if (current) {
        if (!current.isDirectory()) throw new Error("That path is already occupied by another filesystem entry.");
        return result(request2, startedAt, `Directory already exists: ${destination}`, { path: op.path, directory: destination, created: false });
      }
    } catch (error) {
      return { ok: false, output: error instanceof Error ? error.message : "Invalid directory path.", evidence: [] };
    }
    const detail = `Target: ${request2.target.id}
Workspace: ${request2.workspace ?? "."}
Create directory: ${destination}`;
    if (!await approval(request2, "write", `Crea cartella ${op.path}`, detail)) return denied();
    const approvedDestination = await workspace10.resolve(op.path, true);
    const currentParent = await (0, import_promises26.lstat)(import_node_path21.default.dirname(approvedDestination));
    if (approvedDestination !== destination || parent.dev !== currentParent.dev || parent.ino !== currentParent.ino) throw new Error("Directory path changed during approval.");
    await (0, import_promises26.mkdir)(destination, { mode: 448 });
    if (!(await (0, import_promises26.lstat)(await workspace10.resolve(op.path))).isDirectory()) throw new Error("Cannot confirm the created directory.");
    return result(request2, startedAt, `Directory created: ${destination}`, { path: op.path, directory: destination, created: true });
  }
  if (op.kind === "write") {
    if (typeof op.content !== "string" || Buffer.byteLength(op.content) > MAX_FILE_BYTES || op.content.includes("\0")) throw new Error("Text file exceeds 500 KB or is invalid.");
    await workspace10.resolve(op.path, true);
    let before;
    try {
      before = await workspace10.read(op.path);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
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
    await workspace10.write(op.path, op.content, before);
    const saved = result(request2, startedAt, `Saved ${op.path}; SHA256 ${sha256(op.content)}`, { beforeSha256: before === void 0 ? null : sha256(before), sha256: sha256(op.content) });
    const savedPath = import_node_path21.default.posix.normalize(op.path);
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
          await workspaceDigest(workspace10, files, preview);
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
      const outcome = await runRecipe(request2, workspace10, command);
      if (!before || request2.signal.aborted || outcome.evidence.some((entry) => entry.timedOut || entry.cancelled)) return outcome;
      const after = await snapshot2().catch((error) => {
        if (outcome.ok) throw error;
        request2.signal.throwIfAborted();
        return void 0;
      });
      if (!after) return outcome;
      const observed = compareFileSnapshots(before, after);
      if (op.captureOutputs && observed.length > 256 && outcome.ok)
        throw new Error("La ricetta ha modificato pi\xF9 di 256 file. Ispeziona il workspace prima di proseguire.");
      const fileChanges = observed.slice(0, 256);
      const commandReceipt = outcome.evidence[0];
      const patches = await observedPatches(workspace10, previous.texts, fileChanges, {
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
    return await runRecipe(request2, workspace10, command);
  }
  if (op.kind === "deploy") {
    const deployment = request2.target.deployments?.find((item) => item.id === op.recipeId);
    if (!deployment) throw new Error("Deployment recipe is not configured.");
    return await deploy(request2, workspace10, deployment, startedAt);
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
        for (const key2 of health.version.jsonField.split(".")) value2 = value2 && typeof value2 === "object" && Object.prototype.hasOwnProperty.call(value2, key2) ? value2[key2] : void 0;
        reported = value2;
      }
      artifactDigest = typeof reported === "string" && /^[a-f0-9]{64}$/u.test(reported) ? reported : void 0;
      const matchesText = !health.expectedText || text.includes(health.expectedText);
      const matchesVersion = Boolean(artifactDigest) && (!expectedArtifactDigest || artifactDigest === expectedArtifactDigest);
      if (status === (health.expectedStatus ?? 200) && matchesText && matchesVersion) return { ok: true, status, artifactDigest, output: `Health verified: HTTP ${status}; artifact SHA256 ${artifactDigest}.` };
      detail = `Health mismatch: HTTP ${status}${!matchesText ? ", expected text absent" : ""}${!matchesVersion ? ", artifact identity absent or different" : ""}.`;
    } catch (error) {
      request2.signal.throwIfAborted();
      detail = `Health check failed: ${error instanceof Error ? error.message : "request error"}`;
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
async function releaseStep(request2, workspace10, _deployment, phase, recipeId, index, environment) {
  const step = { id: `${phase}:${index}:${recipeId}`, phase, recipeId, state: "running", startedAt: (/* @__PURE__ */ new Date()).toISOString() };
  await request2.assertWritable?.();
  await request2.recordStep?.(step);
  try {
    const result2 = await runRecipe(request2, workspace10, recipe(request2, recipeId), environment);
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
  } catch (error) {
    step.state = "uncertain";
    step.finishedAt = (/* @__PURE__ */ new Date()).toISOString();
    await request2.recordStep?.(step);
    throw Object.assign(new Error(`Release step ${step.id} has an uncertain outcome: ${error instanceof Error ? error.message : "execution error"}`), { code: "EXECUTION_UNCERTAIN" });
  }
}
async function deploy(request2, workspace10, deployment, startedAt) {
  if (!deployment.verify.length || !deployment.steps.length) throw new Error("A deployment requires verification and deployment steps.");
  if (deployment.artifact?.mode !== "snapshot") throw new Error('Deployment recipe must select artifact.mode="snapshot" and consume the approved artifact from its working directory.');
  validateHealthVersion(deployment);
  const operation = request2.operation.kind === "deploy" ? request2.operation : void 0;
  if (operation?.expectedWorkspaceDigest && !operation.expectedArtifactDigest) throw new Error("The old verification receipt has no artifact identity. Reverify with the RC2 runner before deploying.");
  if (operation?.expectedArtifactDigest && !/^[a-f0-9]{64}$/u.test(operation.expectedArtifactDigest)) throw new Error("Invalid approved artifact digest.");
  for (const id of deployment.verify) if (!recipe(request2, id).verification) throw new Error("Deployment verification recipes must be explicitly marked verification.");
  for (const id of [...deployment.steps, ...deployment.rollback ?? []]) recipe(request2, id);
  const evidence = [], output2 = [];
  const before = await revision(workspace10);
  if (operation?.expectedWorkspaceDigest && before.digest !== operation.expectedWorkspaceDigest || operation?.expectedArtifactDigest && before.artifactDigest !== operation.expectedArtifactDigest) {
    return { ok: false, output: "Source or compiled artifact changed after verification. Reverify the candidate before releasing.", evidence };
  }
  for (const id of deployment.verify) {
    const verified = await runRecipe(request2, workspace10, recipe(request2, id));
    evidence.push(...verified.evidence);
    output2.push(`[verify ${id}]
${verified.output}`);
    if (!verified.ok) return { ok: false, output: output2.join("\n"), evidence };
  }
  const source3 = await revision(workspace10);
  if (operation?.expectedWorkspaceDigest && source3.digest !== operation.expectedWorkspaceDigest || operation?.expectedArtifactDigest && source3.artifactDigest !== operation.expectedArtifactDigest) {
    return { ok: false, output: "Verification rebuilt a different source or artifact. A new verification receipt and approval are required.", evidence };
  }
  const staged = await stageArtifact(workspace10.root, request2.signal);
  let effectDispatched = false;
  try {
    if (staged.manifest.digest !== source3.artifactDigest) return { ok: false, output: "Artifact changed while staging. No deployment step ran.", evidence };
    const previous = await checkHealth(request2, deployment, void 0, true);
    const previousArtifactDigest = previous.ok ? previous.artifactDigest : void 0;
    const detail = `Target: ${request2.target.id}
Workspace: ${request2.workspace ?? "."}
Release: ${deployment.label}
Source SHA256: ${source3.digest}
Artifact SHA256: ${staged.manifest.digest}
Files: ${staged.manifest.entries.filter((entry) => entry.kind === "file").length}; bytes: ${staged.manifest.bytes}
Previous running artifact: ${previousArtifactDigest ?? "not attested"}
Verification passed: ${deployment.verify.join(", ")}
Steps: ${deployment.steps.map((id) => JSON.stringify(recipe(request2, id).argv)).join("\n")}
Health: ${deployment.health.url}
Rollback on failure: ${(deployment.rollback ?? []).join(", ") || "not configured"}
Deployment commands consume the frozen artifact snapshot, not the mutable checkout.`;
    if (!await approval(request2, "deployment", `Deploy ${deployment.label}`, detail)) return { ...denied(), evidence };
    const current = await revision(workspace10);
    if (current.digest !== source3.digest || current.artifactDigest !== staged.manifest.digest) return { ok: false, output: "Source or compiled artifact changed during release approval. No deployment step ran.", evidence };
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
      sourceDigest: source3.digest,
      healthArtifactDigest: health?.artifactDigest,
      previousArtifactDigest,
      rollbackArtifactDigest: rollbackHealth?.artifactDigest,
      operationId: request2.operationId
    });
    return { ok, output: output2.join("\n").slice(-96e3), evidence, data: { artifact: staged.manifest, source: source3, previousArtifactDigest } };
  } catch (error) {
    if (effectDispatched) throw Object.assign(new Error(`Deployment outcome requires reconciliation: ${error instanceof Error ? error.message : "interrupted"}`), { code: "EXECUTION_UNCERTAIN" });
    throw error;
  } finally {
    await staged.dispose();
  }
}

// src/execution/editor-native-command.ts
var import_node_child_process7 = require("node:child_process");
var import_node_crypto15 = require("node:crypto");
var import_node_fs12 = require("node:fs");
var import_promises27 = require("node:fs/promises");
var import_node_os11 = require("node:os");
var import_node_path22 = __toESM(require("node:path"), 1);
var import_promises28 = require("node:timers/promises");
var windows = process.platform === "win32";
var system32 = () => import_node_path22.default.join(process.env.SystemRoot || process.env.SYSTEMROOT || "C:\\Windows", "System32");
var searchPath = () => process.env.PATH ?? (windows ? process.env.Path : void 0) ?? "";
async function executableFile(candidate) {
  if (!import_node_path22.default.isAbsolute(candidate) || windows && !/^[a-z]:\\.*\.exe$/iu.test(candidate)) return;
  try {
    const file = await (0, import_promises27.realpath)(candidate);
    if (!(await (0, import_promises27.lstat)(file)).isFile() || windows && !/^[a-z]:\\.*\.exe$/iu.test(file)) return;
    await (0, import_promises27.access)(file, import_node_fs12.constants.X_OK);
    return file;
  } catch {
    return;
  }
}
async function editorNativeShell() {
  if (windows) {
    const pwsh = import_node_path22.default.join(process.env.ProgramW6432 || process.env.ProgramFiles || "C:\\Program Files", "PowerShell", "7", "pwsh.exe");
    return await executableFile(pwsh) ?? executableFile(import_node_path22.default.join(system32(), "WindowsPowerShell", "v1.0", "powershell.exe"));
  }
  if (process.platform === "darwin") return executableFile("/bin/zsh");
  if (process.platform === "linux") return executableFile("/bin/bash");
}
async function resolveExecutable(name, cwd, shell) {
  const binary = windows && !/\.exe$/iu.test(name) ? name + ".exe" : name;
  if (windows && /^[a-z]:[^\\/]|^\\\\|\.cmd$|\.bat$/iu.test(name)) {
    throw new AppError(400, "COMMAND_EXECUTABLE", "Usa un eseguibile locale. Per gli script specifica PowerShell e i suoi argomenti.");
  }
  const explicit = import_node_path22.default.isAbsolute(binary) || binary.includes("/") || windows && binary.includes("\\");
  const candidates = explicit ? [import_node_path22.default.resolve(cwd, binary)] : searchPath().split(import_node_path22.default.delimiter).filter(import_node_path22.default.isAbsolute).map((folder) => import_node_path22.default.join(folder, binary));
  if (!explicit) {
    if (binary.toLowerCase() === import_node_path22.default.basename(shell).toLowerCase()) candidates.unshift(shell);
    if (windows && binary.toLowerCase() === "powershell.exe")
      candidates.unshift(import_node_path22.default.join(system32(), "WindowsPowerShell", "v1.0", "powershell.exe"));
  }
  for (const candidate of candidates) {
    const file = await executableFile(candidate);
    if (file) return file;
  }
}
async function stopGroup(pid) {
  try {
    process.kill(-pid, "SIGTERM");
    for (let attempt = 1; attempt <= 60; attempt++) {
      await (0, import_promises28.setTimeout)(25);
      process.kill(-pid, attempt === 20 ? "SIGKILL" : 0);
    }
  } catch (error) {
    return error.code === "ESRCH";
  }
  return false;
}
async function runNativeProcess(argv, cwd, timeoutMs, signal) {
  const env9 = cleanEnvironment();
  const taskkill = windows ? await executableFile(import_node_path22.default.join(system32(), "taskkill.exe")) : void 0;
  if (windows) {
    assert(taskkill, 409, "COMMAND_EXECUTABLE", "Impossibile verificare il controllo dei processi di Windows.");
    env9.PATH = searchPath();
    env9.SystemRoot = import_node_path22.default.dirname(system32());
    for (const key2 of ["USERPROFILE", "USERNAME", "APPDATA", "LOCALAPPDATA", "ProgramFiles", "ProgramFiles(x86)", "ProgramData", "TEMP", "TMP", "WINDIR"]) {
      if (process.env[key2]) env9[key2] = process.env[key2];
    }
  }
  signal.throwIfAborted();
  const startedAt = (/* @__PURE__ */ new Date()).toISOString();
  const child = (0, import_node_child_process7.spawn)(argv[0], argv.slice(1), { cwd, env: env9, shell: false, detached: !windows, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  const hash2 = (0, import_node_crypto15.createHash)("sha256");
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
        (0, import_node_child_process7.execFile)(
          taskkill,
          ["/PID", String(pid), "/T", "/F"],
          { cwd: import_node_path22.default.dirname(taskkill), env: env9, windowsHide: true, timeout: 5e3 },
          (error) => resolve(!error)
        );
      }) : await stopGroup(pid);
      if (!stopped && child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    }
    const drained = await Promise.race([closed.catch(() => false), (0, import_promises28.setTimeout)(1e3, false, { ref: false })]);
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
  const entry = await (0, import_promises27.lstat)(file);
  return sha256(JSON.stringify([file, entry.dev, entry.ino, entry.size, entry.ctimeMs, entry.mtimeMs]));
}
async function executeEditorNativeCommand(request2, shell, guard2) {
  const { operation: op, operationId, target: target2, signal, workspace: relative = "." } = request2;
  assert(
    op.kind === "process" && typeof operationId === "string" && operationId.trim() && target2.kind === "local" && target2.id.startsWith("editor:") && request2.assertWritable,
    403,
    "EDITOR_JOB",
    "Comando privo di una sessione e di un\u2019operazione autorizzabili."
  );
  validateProposedProcess(op);
  const args = [...op.args], timeoutMs = processTimeout(op);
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
  const gitDirectory = /^git(?:\.exe)?$/iu.test(op.executable) ? projectGit(args)?.directory : void 0;
  const inspect2 = async () => {
    signal.throwIfAborted();
    await request2.assertWritable();
    assert(shell && shell === await editorNativeShell(), 409, "EDITOR_SHELL", "La shell disponibile sul PC \xE8 cambiata. Ricollega VS Code.");
    const root2 = await workspaceRoot(target2.workspaceRoot, relative);
    assert(
      !workbenchProtectedPath(root2) && (!target2.workspaceSubdirectoriesOnly || root2 !== await (0, import_promises27.realpath)(target2.workspaceRoot)),
      403,
      "WORKSPACE_SCOPE",
      "Scegli una cartella di lavoro sul PC."
    );
    const cwd2 = await new Workspace(root2, signal).resolve(directory ?? ".");
    const folder = await (0, import_promises27.lstat)(cwd2);
    assert(
      folder.isDirectory() && await (0, import_promises27.realpath)(cwd2) === cwd2 && await (0, import_promises27.realpath)(root2) === root2,
      409,
      "COMMAND_DIRECTORY",
      "La directory di lavoro non \xE8 valida."
    );
    const file2 = await resolveExecutable(op.executable, cwd2, shell);
    signal.throwIfAborted();
    if (!file2) return;
    let gitIdentity;
    if (gitDirectory && /^git(?:\.exe)?$/iu.test(import_node_path22.default.basename(file2))) {
      try {
        const child = await new Workspace(cwd2, signal).resolve(windows ? gitDirectory.replaceAll("\\", "/") : gitDirectory);
        const stat4 = await (0, import_promises27.lstat)(child);
        if (stat4.isDirectory() && await (0, import_promises27.realpath)(child) === child) gitIdentity = directoryIdentity(stat4);
      } catch {
        signal.throwIfAborted();
      }
    }
    const identity2 = sha256(JSON.stringify([
      directoryIdentity(await (0, import_promises27.lstat)(root2)),
      directoryIdentity(folder),
      await binaryIdentity(shell),
      await binaryIdentity(file2),
      searchPath(),
      ...gitIdentity ? [gitIdentity] : []
    ]));
    return { root: root2, cwd: cwd2, file: file2, identity: identity2, gitIdentity };
  };
  const plan = await inspect2();
  if (!plan) return unavailableExecutable();
  const { root, cwd, file } = plan;
  await guard2?.(file);
  const scriptFlag = args.findIndex((arg) => /^-(?:Command|c)$/iu.test(arg));
  const script = scriptFlag >= 0 && scriptFlag === args.length - 2 ? args[scriptFlag + 1] : void 0;
  if (windows && script && /^(?:pwsh|powershell)\.exe$/iu.test(import_node_path22.default.basename(file)) && !/^\s*(?:using\s|param\s*\(|#requires|\[CmdletBinding)/iu.test(script)) {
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
    (0, import_node_os11.hostname)() + " \xB7 " + platform + " " + process.arch + " \xB7 Tempo massimo " + timeoutMs / 1e3 + " s",
    "",
    "Il comando parte nella cartella indicata, senza isolamento. Pu\xF2 usare la rete e accedere anche ai file esterni consentiti al tuo utente.",
    ...flags.length ? ["", "Argomenti", ...flags.map((arg, i) => i + 1 + ")  " + (!arg || /[\x00-\x1f\x7f]|^\s|\s$/u.test(arg) ? JSON.stringify(arg) : arg))] : [],
    ...readable ? ["", "Script", args[args.length - 1]] : []
  ].join("\n");
  const approved = await request2.approve({
    kind: "command",
    requiresExplicitApproval: true,
    title: "Esegui sul PC \xB7 " + import_node_path22.default.basename(file),
    ...plan.gitIdentity && { verifiedGitDirectory: true },
    detail,
    targetId: target2.id,
    workspace: relative,
    digest: sha256(JSON.stringify([target2.id, operationId, relative, plan.identity, argv, detail]))
  });
  if (!approved) return { ok: false, denied: true, output: "Comando rifiutato. Comando proposto non eseguito. Non riproporre l\u2019effetto con altri strumenti.", evidence: [] };
  const previous = previousTextSnapshot();
  const snapshot2 = async (before2 = false) => {
    if (!op.observeChanges) return;
    const files = /* @__PURE__ */ new Map();
    try {
      if (root === await (0, import_promises27.realpath)((0, import_node_os11.homedir)())) return;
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
      current && current.identity === plan.identity && current.root === root && current.cwd === cwd && current.file === file,
      409,
      "WORKSPACE_CHANGED",
      "La destinazione o l\u2019eseguibile \xE8 cambiato dopo l\u2019approvazione."
    );
    signal.throwIfAborted();
  };
  await recheck();
  const before = await snapshot2(true);
  if (op.observeChanges) await recheck();
  const observed = await runNativeProcess(argv, cwd, timeoutMs, signal);
  const { output: raw, ...receipt3 } = observed;
  const output2 = visibleToolText(raw).slice(-96e3);
  const terminal = terminalReceipt(argv, cwd, output2, observed.truncated, observed.exitCode);
  const evidence = { ...receipt3, kind: "process", targetId: target2.id, workspace: relative, terminal, operationId };
  const result2 = {
    ok: observed.ok,
    output: output2,
    exitCode: observed.exitCode,
    evidence: [evidence],
    data: { native: true, fileChangesUnavailable: true }
  };
  if (!before || observed.cancelled || observed.nativeStopConfirmed === false) return result2;
  await recheck();
  const after = await snapshot2();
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

// src/execution/editor-guard.ts
var import_node_path25 = __toESM(require("node:path"), 1);

// src/execution/editor-command-guard.ts
var import_node_path24 = __toESM(require("node:path"), 1);

// src/execution/editor-protection.ts
var import_promises29 = require("node:fs/promises");
var import_node_os12 = require("node:os");
var import_node_path23 = __toESM(require("node:path"), 1);
var deny = (message = "Il percorso \xE8 protetto oppure contiene dati protetti.") => {
  throw new AppError(403, "EDITOR_PROTECTED", message);
};
var invalidSettings = () => deny("Controlla le cartelle protette di YED1Z. Usa percorsi assoluti locali o relativi alla cartella utente con ~/.");
var paths = (platform) => platform === "win32" ? import_node_path23.default.win32 : import_node_path23.default.posix;
function validAbsolute(platform, value2) {
  if (typeof value2 !== "string" || /[\x00-\x1f\x7f]/u.test(value2)) return false;
  if (platform !== "win32") return value2.startsWith("/") && !value2.split("/").includes("..");
  return /^[a-z]:[\\/]/iu.test(value2) && !value2.slice(3).split(/[\\/]/u).some((part) => part !== "." && (/[<>:"|?*]|[. ]$/u.test(part) || /~\d+(?:\.|$)/u.test(part) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part)));
}
function editorProtection(folders = [], platform = process.platform, home = (0, import_node_os12.homedir)(), env9 = process.env) {
  if (!["win32", "darwin", "linux"].includes(platform) || !validAbsolute(platform, home) || !Array.isArray(folders))
    return invalidSettings();
  const os5 = paths(platform);
  const protectedFolders = /* @__PURE__ */ new Set();
  for (const raw of folders) {
    if (typeof raw !== "string" || raw !== raw.trim() || /[*?]/u.test(raw)) return invalidSettings();
    const value2 = raw === "~" || raw.startsWith("~/") || platform === "win32" && raw.startsWith("~\\") ? home + raw.slice(1) : raw;
    if (!validAbsolute(platform, value2)) return invalidSettings();
    protectedFolders.add(os5.normalize(value2));
  }
  const policy = { platform, home: os5.normalize(home), protectedFolders: [...protectedFolders] };
  if (platform !== "win32") return policy;
  const windowsSystem = [
    env9.SystemRoot,
    env9.windir,
    env9.ProgramFiles,
    env9["ProgramFiles(x86)"],
    env9.ProgramW6432,
    env9.ProgramData,
    env9.APPDATA
  ].filter((value2) => !!value2);
  const windowsLocal = env9.LOCALAPPDATA;
  if (windowsSystem.some((folder) => !validAbsolute(platform, folder)) || windowsLocal && !validAbsolute(platform, windowsLocal))
    return invalidSettings();
  return { ...policy, windowsSystem, windowsLocal };
}
function key(platform, absolute) {
  let value2 = paths(platform).normalize(absolute);
  if (platform === "win32") value2 = value2.replaceAll("\\", "/");
  if (platform !== "linux") value2 = value2.toLowerCase();
  if (platform === "darwin") value2 = value2.normalize("NFC").replace(/^\/private(?=\/(?:var|tmp|etc)(?:\/|$))/u, "");
  return value2.replace(/\/$/u, "");
}
var inside = (target2, root) => target2 === root || target2.startsWith(root + "/");
var blocked = (target2, folder, cwd) => inside(target2, folder) || !cwd && inside(folder, target2);
var userPrivate = /* @__PURE__ */ new Set([
  ".ssh",
  ".gnupg",
  ".aws",
  ".azure",
  ".config",
  ".local",
  ".docker",
  ".kube",
  ".cloudflared",
  ".vscode",
  ".vscode-server",
  ".vscode-insiders",
  ".codex",
  ".claude",
  ".gitconfig",
  ".git-credentials",
  ".netrc",
  ".npmrc",
  ".profile",
  ".bash_profile",
  ".bashrc",
  ".zprofile",
  ".zshrc",
  ".bash_history",
  ".zsh_history"
]);
var personalRoots = /* @__PURE__ */ new Set(["desktop", "documents", "downloads", "pictures", "music", "videos", "movies", "onedrive", "public"]);
function protectedHome(platform, target2, profile, cwd) {
  if (inside(profile, target2)) return !cwd;
  if (!inside(target2, profile)) return false;
  const child = target2.slice(profile.length + 1);
  if (userPrivate.has(child.split("/")[0]) || !cwd && personalRoots.has(child.toLowerCase())) return true;
  if (platform === "darwin") return inside(child, "library");
  return platform === "win32" && inside(child, "appdata") && !child.startsWith("appdata/local/temp/");
}
function protectedSystem(policy, target2, cwd) {
  const { platform } = policy;
  if (platform === "win32") {
    if (/^[a-z]:$/u.test(target2) || /^[a-z]:\/users$/u.test(target2)) return true;
    if (/^[a-z]:\/(?:windows|program files(?: \(x86\))?|programdata|boot|efi|recovery|system volume information|\$recycle\.bin|pagefile\.sys|swapfile\.sys|hiberfil\.sys|bootmgr)(?:\/|$)/u.test(target2)) return true;
    if (policy.windowsSystem?.some((folder) => blocked(target2, key(platform, folder), cwd))) return true;
    if (!policy.windowsLocal) return false;
    const local = key(platform, policy.windowsLocal);
    return blocked(target2, local, cwd) && !target2.startsWith(local + "/temp/");
  }
  if (!target2 || /^\/(?:home|users|Users|mnt|media|tmp|srv|opt|root)$/u.test(target2)) return true;
  if (/^\/(?:bin|sbin|boot|dev|etc|lib(?:32|64|x32)?|proc|run|sys|usr)(?:\/|$)/u.test(target2)) return true;
  if (platform === "darwin" && (/^\/(?:applications|system|library|network|cores)(?:\/|$)/u.test(target2) || target2 === "/private" || /^\/volumes(?:\/[^/]+)?$/u.test(target2))) return true;
  if (target2.startsWith("/var/tmp/") || platform === "darwin" && target2.startsWith("/var/folders/")) return false;
  return inside(target2, "/var");
}
function privateEntry(name) {
  return /^(?:\.git|\.ssh|\.gnupg)$/iu.test(name) || /^\.env(?:\.|$)/iu.test(name) && !/^\.env\.(?:example|sample|template)$/iu.test(name);
}
function protectedEditorPath(policy, absolute, options2 = {}) {
  const cwd = options2.workingDirectory === true;
  const { platform } = policy;
  if (!validAbsolute(platform, absolute)) return true;
  const target2 = key(platform, absolute);
  return target2.split("/").some(privateEntry) || protectedSystem(policy, target2, cwd) || protectedHome(platform, target2, key(platform, policy.home), cwd) || policy.protectedFolders.some((folder) => blocked(target2, key(platform, folder), cwd));
}
async function canonical(absolute, mutation = false) {
  let existing = absolute;
  while (true) {
    const entry = await (0, import_promises29.lstat)(existing).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (entry) {
      if (mutation && !entry.isDirectory() && (existing === absolute ? !entry.isFile() || entry.nlink !== 1 : !entry.isSymbolicLink())) return deny();
      return {
        absolute: import_node_path23.default.join(await (0, import_promises29.realpath)(existing), import_node_path23.default.relative(existing, absolute)),
        directory: existing === absolute && entry.isDirectory()
      };
    }
    const parent = import_node_path23.default.dirname(existing);
    if (parent === existing) return deny();
    existing = parent;
  }
}
async function checkEditorMutation(policy, absolute, options2 = {}) {
  const cwd = options2.workingDirectory === true;
  const { platform } = policy;
  if (platform !== process.platform || protectedEditorPath(policy, absolute, options2)) deny();
  try {
    const resolved = await canonical(absolute, true);
    const target2 = key(platform, resolved.absolute);
    const profile = key(platform, (await canonical(policy.home)).absolute);
    if (target2 !== key(platform, absolute) || protectedHome(platform, target2, profile, cwd)) deny();
    for (const folder of policy.protectedFolders) {
      if (blocked(target2, key(platform, (await canonical(folder)).absolute), cwd)) deny();
    }
    if (resolved.directory && !cwd && options2.writableMount !== true) {
      let count = 0;
      for await (const item of await (0, import_promises29.opendir)(absolute, { bufferSize: 256 })) {
        if (++count > 2e4) deny("Troppi elementi da verificare. Scegli una sottocartella.");
        if (privateEntry(item.name)) deny();
      }
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    deny("Operazione bloccata. Non \xE8 stato possibile verificare il percorso o le cartelle protette.");
  }
}

// src/execution/editor-command-guard.ts
function block() {
  throw new AppError(
    403,
    "EDITOR_PROTECTED",
    "Il comando pu\xF2 eliminare dati protetti o ha una destinazione incerta."
  );
}
var removals = /* @__PURE__ */ new Set([
  "rm",
  "rmdir",
  "unlink",
  "rimraf",
  "trash",
  "srm",
  "shred",
  "del",
  "erase",
  "rd",
  "remove-item",
  "ri",
  "clear-content",
  "clc",
  "mv",
  "move",
  "move-item",
  "mi",
  "rename",
  "rename-item",
  "ren",
  "rni",
  "truncate"
]);
var shells = /^(?:sh|bash|dash|zsh|ksh|fish|cmd|powershell|pwsh|wsl)$/u;
var delegates = /^(?:sudo|doas|env|command|exec|nice|nohup|xargs|find|busybox|toybox|npx|npm|pnpm|yarn|corepack|bunx)$/u;
var interpreters = /^(?:python[\d.]*|py|node(?:js)?|bun|deno|perl|ruby|php|osascript)$/u;
var destructiveShell = new RegExp("(?:^|[\\s/\\\\;|&({])(?:" + [...removals, "git-rm"].join("|") + ")(?:\\.exe)?(?=$|[\\s;|&)])", "iu");
var destructiveOperations = [
  /\b(?:rmtree|removedirs|unlink(?:sync)?|rmdir(?:sync)?|rm(?:sync)?|(?:os|shutil)\.remove|remove_all|remove_dir_all|remove_file)\s*\(/iu,
  /\b(?:(?:directory|file)(?:\]?::|\.)delete|deletefile|deletefolder|removeitematpath|trashitematurl)\s*\(/iu,
  /(?:^|[\s/\\;|&({])(?:mkfs(?:\.\w+)?|mkswap|wipefs|blkdiscard|diskpart|fdisk|sfdisk|parted|zpool\s+destroy)(?:\.exe)?(?=$|[\s;|&])/iu,
  /\bdiskutil\s+(?:erase\w*|partition\w*|zero\w*|secureerase|apfs\s+delete\w*)\b/iu,
  /\b(?:format(?:\.com)?\s+(?:\/\w+\s+)*[a-z]:|format-volume|clear-disk|remove-partition|initialize-disk|reset-physicaldisk|cipher\s+\/w)/iu,
  /(?:^|\s)-delete\b|\b(?:rsync\b[^;|&\n]*--delete|robocopy\b[^;|&\n]*\/(?:mir|purge|move?)\b|dd\b[^;|&\n]*\bof=)/iu,
  /\b(?:invoke-expression|iex|frombase64string)\b/iu,
  /\b(?:pwsh|powershell)(?:\.exe)?\b[^;|&\n]*\s[-/](?:e|ec|en|enc|enco|encod|encode|encoded\w*)(?=[:\s]|$)/iu
];
var nameOf = (file) => import_node_path24.default.win32.basename(file).toLowerCase().replace(/\.(?:exe|com|bat|cmd)$/u, "");
async function target(policy, cwd, root, value2) {
  const windows2 = policy.platform === "win32";
  const paths2 = windows2 ? import_node_path24.default.win32 : import_node_path24.default.posix;
  if (!value2 || /[\x00-\x1f$%`*?[\]{}~!^]/u.test(value2) || /(?:^|[\\/])\.\.(?:$|[\\/])/u.test(value2) || (windows2 ? /^(?:[\\/]|[a-z]:(?![\\/]))/iu.test(value2) : value2.includes("\\"))) block();
  const absolute = paths2.resolve(cwd, value2);
  const relative = paths2.relative(root, absolute);
  if (!relative || relative === ".." || relative.startsWith(".." + paths2.sep) || paths2.isAbsolute(relative)) block();
  await checkEditorMutation(policy, absolute);
}
function destructive(command) {
  if (destructiveOperations.some((pattern) => pattern.test(command))) return true;
  if (!/(?:^|[\s/\\;|&])git(?:\.exe)?\s/iu.test(command)) return false;
  return /\breset\s+[^;|&\n]*--(?:hard|merge|keep)\b|\b(?:clean|restore|rm|read-tree)\b|\bstash\s+(?:drop|clear)\b/iu.test(command) || /\b(?:checkout|switch)\s+[^;|&\n]*(?:--force\b|-f\b|--discard-changes\b|--\s|\.(?=\s|$))/iu.test(command);
}
function literalRemoval(script) {
  if (/[;&|(),<>$%`*!^?[\]{}~\r\n]/u.test(script)) block();
  const text = script.trim();
  const token = /(?:'([^']*)'|"([^"]*)"|([^\s'"]+))(?:\s+|$)/uy;
  const words = [];
  while (token.lastIndex < text.length) {
    const match = token.exec(text);
    if (!match || words.length > 100) block();
    words.push(match[1] ?? match[2] ?? match[3]);
  }
  if (!removals.has(nameOf(words.shift() ?? ""))) block();
  return words;
}
function operands(args, cmd) {
  const files = [];
  let options2 = true;
  for (const arg of args) {
    if (options2 && arg === "--") {
      options2 = false;
      continue;
    }
    if (options2 && /^(?:-[rfidv]+|--(?:force|recursive|verbose|dir)|-(?:recurse|force|path|literalpath))$/iu.test(arg)) continue;
    if (cmd && /^\/[sqfp]+$/iu.test(arg)) continue;
    if (options2 && arg.startsWith("-")) block();
    files.push(arg);
  }
  if (!files.length) block();
  return files;
}
async function checkEditorCommand(policy, executable, args, cwd, root) {
  const program2 = nameOf(executable);
  let remaining = 100;
  const check4 = (value2) => {
    if (--remaining < 0) block();
    return target(policy, cwd, root, value2);
  };
  if (program2 === "git" && args[0] && !args[0].startsWith("-")) {
    if (args[0] === "clean" && /^(?:-[dfixn]*n[dfixn]*|--dry-run)$/u.test(args[1] ?? "")) return;
    if (/^(?:commit|log|status|diff|show|grep|ls-files)$/u.test(args[0])) return;
  }
  if (program2 === "format" || program2 === "git-rm" || destructive(program2 + " " + args.join(" "))) block();
  if (removals.has(program2)) {
    for (const operand of operands(args, false)) await check4(operand);
    return;
  }
  if (program2 === "cp" || program2 === "copy") {
    if (args.some((arg) => /^-[a-z]*t|^--target-directory/iu.test(arg))) block();
    await check4(args.at(-1) ?? "");
    return;
  }
  if (program2 === "tee") {
    for (const file of args) if (!file.startsWith("-")) await check4(file);
    return;
  }
  const shell = shells.test(program2);
  if (!shell && !delegates.test(program2) && !interpreters.test(program2)) return;
  const scriptFlag = args.findIndex((arg) => /^[-/](?:[a-z]*c|command|k)$/iu.test(arg));
  const script = (shell && scriptFlag >= 0 ? args.slice(scriptFlag + 1) : args).join(" ");
  const normalized = script.replace(/['"]\s*\+\s*['"]/gu, "").replace(/\\\r?\n/gu, "").replace(/['"`^]/gu, "").replace(/\\(?=[a-z])/giu, "");
  if (destructive(normalized)) block();
  if (destructiveShell.test(script) || destructiveShell.test(normalized)) {
    if (!shell) block();
    for (const operand of operands(literalRemoval(script), program2 === "cmd")) await check4(operand);
  }
  const fileWrites = /\b(?:writeFile(?:Sync)?|appendFile(?:Sync)?|createWriteStream|writeAllText|writeAllBytes)\s*\(\s*(['"])([^'"]+)\1/giu;
  for (const m of script.matchAll(fileWrites)) await check4(m[2]);
  if (shell) {
    const writes = /(?:\b(?:Set-Content|Add-Content|Out-File|sc|ac)\s+(?:-(?:LiteralPath|Path|FilePath)\s+)?|(?<![=>])>>?\s*)('[^']*'|"[^"]*"|[^\s;|]+)/giu;
    for (const m of script.matchAll(writes)) {
      const value2 = m[1].replace(/^['"]|['"]$/gu, "");
      if (value2.startsWith("-")) block();
      if (!/^(?:\/dev\/null|nul|\$null|&[012])$/iu.test(value2)) await check4(value2);
    }
  }
}

// src/execution/editor-guard.ts
function editorGuard(mount, job, settings) {
  const operation = job.operation;
  const root = job.folder?.path ?? mount.path;
  let executable;
  return async (resolved) => {
    if (operation.kind !== "export-asset" && operation.kind !== "write" && operation.kind !== "create-directory" && operation.kind !== "trash-workbench-entry" && operation.kind !== "process") return;
    if (operation.kind === "process") validateProposedProcess(operation);
    if (resolved) executable = resolved;
    const options2 = settings?.();
    if (!options2 || !options2.enableFolderGuard && !options2.protectedFolders.length && !options2.requireIsolatedCommands) return;
    const policy = editorProtection(options2.protectedFolders);
    if (operation.kind !== "process") {
      await checkEditorMutation(policy, import_node_path25.default.resolve(root, operation.path));
      if (operation.kind === "export-asset" && operation.manifest)
        await checkEditorMutation(policy, import_node_path25.default.resolve(root, operation.path + ".manifest.json"));
      return;
    }
    if (!mount.commandSandbox && options2.requireIsolatedCommands)
      throw new AppError(403, "EDITOR_PROTECTED", "La protezione di questo PC richiede un ambiente isolato. Usa gli strumenti per i file o un esecutore isolato.");
    const cwd = import_node_path25.default.resolve(root, operation.cwd ?? ".");
    if (options2.requireIsolatedCommands) await checkEditorMutation(policy, root, { writableMount: true });
    await checkEditorMutation(policy, cwd, { workingDirectory: true });
    if (/^git(?:\.exe)?$/iu.test(operation.executable)) {
      const directory = projectGit(operation.args)?.directory;
      if (directory) await checkEditorMutation(policy, import_node_path25.default.resolve(cwd, directory), { workingDirectory: true });
    }
    await checkEditorCommand(policy, operation.executable, operation.args, cwd, root);
    if (executable && executable !== operation.executable)
      await checkEditorCommand(policy, executable, operation.args, cwd, root);
  };
}

// src/execution/editor-files.ts
function desktopWorkingRoot(platform = process.platform, home = (0, import_node_os13.homedir)()) {
  return platform === "win32" && import_node_path26.default.win32.dirname(import_node_path26.default.win32.normalize(home)).toLowerCase() === "c:\\users" ? "C:\\Users" : home;
}
async function selectedDirectory(directory, deviceRoot = false) {
  const canonical2 = await (0, import_promises30.realpath)(directory);
  const entry = await (0, import_promises30.lstat)(canonical2);
  const home = await (0, import_promises30.realpath)((0, import_node_os13.homedir)());
  if (deviceRoot) {
    const expected = await (0, import_promises30.realpath)(desktopWorkingRoot(process.platform, home));
    if (entry.isDirectory() && canonical2 === expected && canonical2 !== import_node_path26.default.parse(canonical2).root && !workbenchProtectedPath(canonical2))
      return { path: canonical2, directoryIdentity: directoryIdentity(entry) };
    throw new Error("La radice del computer locale \xE8 cambiata.");
  }
  const relative = import_node_path26.default.relative(canonical2, home);
  const system = process.platform === "win32" && [process.env.SystemRoot, process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.ProgramData].some((directory2) => directory2 && (canonical2.toLowerCase() === directory2.toLowerCase() || canonical2.toLowerCase().startsWith(directory2.toLowerCase() + import_node_path26.default.sep)));
  if (!entry.isDirectory() || system || process.getuid && entry.uid !== process.getuid() || !relative || !import_node_path26.default.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + import_node_path26.default.sep) || workbenchProtectedPath(canonical2) || process.platform === "win32" && !/^[a-z]:\\/i.test(canonical2))
    throw new Error("Scegli una cartella di progetto sul computer, separata dalla home e dalle cartelle di sistema.");
  return { path: canonical2, directoryIdentity: directoryIdentity(entry) };
}
function normalizedDrive(directory) {
  return process.platform === "win32" ? directory.replace(/^[a-z]:/u, (drive) => drive.toUpperCase()) : directory;
}
async function editorChatDirectory(mount, directory, options2 = {}) {
  const current = await selectedDirectory(mount.path, mount.deviceRoot);
  if (current.path !== mount.path || current.directoryIdentity !== mount.directoryIdentity)
    throw new Error("La radice del progetto \xE8 cambiata.");
  const resolved = normalizedDrive(import_node_path26.default.resolve(directory));
  const profile = mount.deviceRoot ? normalizedDrive(await (0, import_promises30.realpath)((0, import_node_os13.homedir)())) : normalizedDrive(current.path);
  const legacy = options2.allowLegacyRoot && resolved === normalizedDrive(current.path);
  if (!import_node_path26.default.isAbsolute(directory) || directory.split(import_node_path26.default.sep).includes("..") || workbenchProtectedPath(directory) || !legacy && resolved !== profile && !resolved.startsWith(profile + import_node_path26.default.sep))
    throw new Error("Scegli una cartella interna alla radice del progetto.");
  const canonical2 = await (0, import_promises30.realpath)(resolved);
  const relative = import_node_path26.default.relative(current.path, canonical2);
  if (resolved !== normalizedDrive(canonical2) || import_node_path26.default.isAbsolute(relative) || relative === ".." || relative.startsWith(".." + import_node_path26.default.sep) || workbenchProtectedPath(canonical2))
    throw new Error("Scegli una cartella interna alla radice del progetto.");
  const entry = await (0, import_promises30.lstat)(canonical2);
  if (!entry.isDirectory()) throw new Error("Seleziona una cartella.");
  return { path: canonical2, workspace: relative.split(import_node_path26.default.sep).join("/") || ".", directoryIdentity: directoryIdentity(entry), rootIdentity: current.directoryIdentity };
}
function protectedJob(reason) {
  return { result: {
    ok: false,
    denied: true,
    evidence: [],
    output: "Protezione del PC. " + reason + " Operazione non eseguita."
  } };
}
async function executeEditorJob(mount, projectId, job, signal, confirmWrite, settings, downloadAsset) {
  if (!job.operation || !editorOperation(job.operation)) return { error: "Strumento non autorizzato per questo progetto." };
  const op = job.operation;
  const nativeShell = op.kind === "process" && !mount.commandSandbox ? mount.nativeShell : void 0;
  if (op.kind === "process" && (mount.platform !== process.platform || !nativeShell && (process.platform !== "linux" || mount.commandSandbox !== COMMAND_SANDBOX) || nativeShell && mount.deviceRoot && !job.folder))
    return { error: "Il PC non offre una shell utilizzabile per questa cartella. Verifica la cartella e la sessione di VS Code." };
  if ("path" in op && op.path !== void 0 && (typeof op.path !== "string" || /[:\\\x00-\x1f\x7f]/u.test(op.path) || workbenchProtectedPath(op.path) || process.platform === "win32" && op.path.split("/").some((part) => part !== "." && (/[<>?"|*]|[. ]$/u.test(part) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part)))))
    return op.kind === "export-asset" || op.kind === "write" || op.kind === "create-directory" || op.kind === "trash-workbench-entry" ? protectedJob("Il percorso richiesto non \xE8 consentito.") : { error: "Il percorso richiesto non \xE8 consentito." };
  const check4 = async () => {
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
  const guard2 = editorGuard(mount, job, settings);
  let confirmed = false;
  try {
    await check4();
    await guard2();
    let approval2;
    const request2 = {
      target: {
        id: "editor:" + projectId,
        nodeId: "editor",
        kind: "local",
        workspaceRoot: mount.path,
        commands: [],
        ...mount.deviceRoot && op.kind === "process" ? { workspaceSubdirectoriesOnly: true } : {}
      },
      workspace: job.folder?.workspace ?? ".",
      operationId: job.operationId,
      signal,
      assertWritable: check4,
      approve: async (proposed) => {
        if (!job.approvalDigest) {
          approval2 = proposed;
          return false;
        }
        if (proposed.digest !== job.approvalDigest) return false;
        await guard2();
        confirmed = await confirmWrite(proposed, guard2) !== false;
        return confirmed;
      }
    };
    if (op.kind === "export-asset" && (!downloadAsset || mount.deviceRoot && !job.folder))
      return protectedJob("Scegli una cartella per la chat e aggiorna l\u2019estensione.");
    const result2 = op.kind === "export-asset" ? await createAssetFiles({
      ...request2,
      operation: op,
      assertWritable: async () => {
        await check4();
        await guard2();
      }
    }, () => downloadAsset(op)) : nativeShell ? await executeEditorNativeCommand({ ...request2, operation: op }, nativeShell, guard2) : await executeLocal({ ...request2, operation: op });
    await check4();
    if (JSON.stringify(result2).length > 2e6) return { error: "Il risultato supera il limite della sessione di VS Code." };
    return { result: result2, ...approval2 ? { approval: approval2 } : {} };
  } catch (error) {
    if (!confirmed && error instanceof AppError && error.code === "EDITOR_PROTECTED") return protectedJob(error.message);
    return { error: error instanceof Error ? error.message : "Operazione sulla cartella non riuscita." };
  }
}

// vscode/src/editor-session.ts
function guardSettings() {
  const config = vscode5.workspace.getConfiguration("yed1z");
  const enabled = config.inspect("enableFolderGuard")?.globalValue;
  const folders = config.inspect("protectedFolders")?.globalValue;
  const isolated = config.inspect("requireIsolatedCommands")?.globalValue;
  if (enabled !== void 0 && typeof enabled !== "boolean" || folders !== void 0 && !Array.isArray(folders) || isolated !== void 0 && typeof isolated !== "boolean")
    throw new AppError(403, "EDITOR_PROTECTED", "Correggi le impostazioni di protezione di YED1Z in VS Code.");
  return { enableFolderGuard: enabled ?? false, protectedFolders: folders ?? [], requireIsolatedCommands: isolated ?? false };
}
async function nativeConsent(detail, signal, waitMs) {
  signal.throwIfAborted();
  const once = "Solo questo comando";
  const prompt = vscode5.window.showWarningMessage("Eseguire il comando su questo PC?", { modal: true, detail }, once);
  const done = new AbortController();
  try {
    const timeout = (0, import_promises32.setTimeout)(waitMs, void 0, { signal: AbortSignal.any([signal, done.signal]) }).then(() => {
      throw new Error("La conferma in VS Code \xE8 scaduta. Il comando non \xE8 stato eseguito.");
    });
    return await Promise.race([prompt, timeout]) === once;
  } catch (error) {
    signal.throwIfAborted();
    throw error;
  } finally {
    done.abort();
  }
}
function bindRun(turn, runId) {
  if (typeof runId !== "string" || !/^run_[a-f0-9]{32}$/u.test(runId)) return false;
  turn.runId ??= runId;
  return turn.runId === runId;
}
function matchesAutomaticTurn(connection, job) {
  const claim = job.automaticTurn, folder = job.folder ?? connection.mount;
  if (!claim) return false;
  const turn = connection.turns.get(claim.id);
  return !!turn && job.operation.kind === "process" && !!job.approvalDigest && turn.conversationId === claim.conversationId && turn.path === folder.path && turn.directoryIdentity === folder.directoryIdentity && bindRun(turn, claim.runId);
}
async function observeRegisteredDirectory(selectedPath) {
  const path34 = await (0, import_promises31.realpath)(selectedPath);
  const entry = await (0, import_promises31.lstat)(path34);
  if (!entry.isDirectory()) throw new Error("La cartella del server non \xE8 disponibile.");
  return { path: path34, directoryIdentity: directoryIdentity(entry) };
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
    if (!vscode5.workspace.isTrusted || !supportsLocalProjectFolders()) return;
    const { mount, device, home } = await this.desktopScope();
    return { localServerRoot: mount.path, localDevice: device, localUserHome: home };
  }
  assertDesktop(generation) {
    if (generation !== this.generation || !vscode5.workspace.isTrusted || !supportsLocalProjectFolders() || !["linux", "darwin", "win32"].includes(process.platform))
      throw new Error("Apri una finestra desktop locale e attendibile di VS Code.");
  }
  async desktopScope() {
    const generation = this.generation;
    this.assertDesktop(generation);
    const home = await (0, import_promises31.realpath)((0, import_node_os14.homedir)());
    const root = await selectedDirectory(desktopWorkingRoot(process.platform, home), true);
    const device = await this.device();
    this.assertDesktop(generation);
    return { mount: { ...root, deviceRoot: true }, home, generation, device };
  }
  async desktopPath(path34) {
    if (typeof path34 !== "string" || !path34 || path34.length > 4096 || path34.includes("\0"))
      throw new Error("Percorso del computer non valido.");
    const { mount, generation } = await this.desktopScope();
    const folder = await editorChatDirectory(mount, path34, { allowLegacyRoot: true });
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
    const key2 = "yed1z.desktop-folder." + sha256(JSON.stringify([client.endpoint, account.userId, scope.device, scope.home]));
    let folder;
    if (action === "restore") {
      const saved = this.context.globalState.get(key2);
      if (!saved || saved.rootIdentity !== scope.mount.directoryIdentity || typeof saved.path !== "string") return;
      folder = await editorChatDirectory(scope.mount, saved.path).catch(() => void 0);
      if (previous !== this.desktopChoice || !folder || folder.path !== saved.path || folder.directoryIdentity !== saved.directoryIdentity || folder.workspace !== saved.workspace) return;
    } else {
      folder = await this.pickDesktopFolder(scope, action);
      if (!folder) return;
      await this.context.globalState.update(key2, folder);
    }
    this.assertDesktop(scope.generation);
    const id = (0, import_node_crypto16.randomBytes)(16).toString("hex");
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
    const { userId, path: path34, choiceId, conversationId } = value2 ?? {};
    const validId2 = (id) => typeof id === "string" && /^[a-zA-Z0-9_-]{1,200}$/u.test(id);
    if (!userId || !path34 || conversationId !== void 0 && !validId2(conversationId) || (conversationId === void 0 ? !validId2(choiceId) : choiceId !== void 0))
      throw new Error("Scegli una cartella su Questo PC.");
    const data = await client.fileContext(conversationId);
    if (data?.user?.id !== userId || !["admin", "operator"].includes(data.user.role))
      throw new Error("Gli strumenti locali richiedono un operatore. Verifica l\u2019accesso a YED1Z.");
    this.assertDesktop(generation);
    let folder;
    if (conversationId) {
      const chat = data.conversations.find((item) => item.id === conversationId);
      const project = data.projects.find((item) => item.id === chat?.projectId);
      if (!chat || chat.ownerId !== userId || chat.serverId || chat.serverScope || !project || project.ownerId !== userId || project.serverId || project.targetId || !project.editorFolder?.deviceRoot)
        throw new Error("Questa conversazione non appartiene a questo computer.");
      if ((chat.editorChatFolder?.path ?? project.editorFolder.path) !== path34) throw new Error("La cartella della conversazione \xE8 cambiata.");
      folder = await this.desktopChatFolder(client, project, chat);
    } else {
      const { choice, scope } = await this.currentDesktopChoice(client, choiceId);
      folder = await this.checkedDesktopFolder(scope, choice);
    }
    this.assertDesktop(generation);
    if (folder.path !== path34) throw new Error("La cartella \xE8 cambiata. Sceglila di nuovo.");
    return folder.path;
  }
  async desktopChatFolder(client, project, chat) {
    const scope = await this.desktopScope();
    if (!project.editorFolder?.deviceRoot || project.editorFolder.device !== scope.device || project.editorFolder.path !== scope.mount.path)
      throw new Error("Questa conversazione non appartiene a questo computer.");
    const saved = chat.editorChatFolder;
    await this.desktopProof(client, project.id, scope);
    const folder = await editorChatDirectory(scope.mount, saved?.path ?? project.editorFolder.path);
    this.assertDesktop(scope.generation);
    if (saved && (folder.directoryIdentity !== saved.directoryIdentity || folder.rootIdentity !== saved.rootIdentity))
      throw new Error("La cartella \xE8 cambiata. Sceglila di nuovo.");
    return folder;
  }
  chatAccess(endpoint2, userId) {
    const generation = this.generation;
    return () => generation === this.generation && vscode5.workspace.isTrusted && this.desktopAccount?.endpoint === endpoint2 && this.desktopAccount.userId === userId;
  }
  desktopTargetCurrent(endpoint2, userId, choiceId) {
    return vscode5.workspace.isTrusted && supportsLocalProjectFolders() && this.desktopAccount?.endpoint === endpoint2 && this.desktopAccount.userId === userId && (!choiceId || this.desktopChoice?.id === choiceId);
  }
  async device() {
    const machineId = process.platform === "linux" ? await (0, import_promises31.readFile)("/etc/machine-id", "utf8").then((value2) => value2.trim()).catch(() => void 0) : void 0;
    return sha256("yed1z-editor\0" + (machineId || vscode5.env.machineId) + "\0" + process.platform);
  }
  async choose(client, expectedCurrent) {
    const endpoint2 = client.endpoint;
    secureEditorEndpoint(endpoint2);
    const generation = this.generation;
    if (!vscode5.workspace.isTrusted) throw new Error("Rendi attendibile la finestra di VS Code per collegare una cartella.");
    if (process.platform !== "win32" && process.platform !== "darwin" && process.platform !== "linux")
      throw new Error("Questo host di VS Code non pu\xF2 eseguire gli strumenti sui file.");
    const picked = await pickEditorWorkspaceFolder(expectedCurrent);
    if (!picked) return;
    const id = (0, import_node_crypto16.randomBytes)(16).toString("hex");
    let selection;
    if (vscode5.env.remoteName === "ssh-remote") {
      const folder = await observeRegisteredDirectory(picked.fsPath);
      const editor = { path: folder.path, machineIdentity: await editorMachineIdentity() };
      const response = await client.request("POST", "/api/workbench/editor", { editor, discover: true }, AbortSignal.timeout(16e3));
      const context = await boundedJson(response);
      if (!response.ok || context?.binding?.path !== folder.path)
        throw new Error(context?.error ?? "Questa cartella non \xE8 raggiungibile da un runner autorizzato sul server di VS Code. Scegli una cartella sotto una radice registrata.");
      selection = { id, endpoint: endpoint2, generation, directoryIdentity: folder.directoryIdentity, recommendation: { id, path: folder.path, editor, binding: context.binding } };
    } else {
      const folder = await selectedDirectory(picked.fsPath);
      const key2 = (0, import_node_crypto16.randomBytes)(32).toString("hex");
      selection = { id, endpoint: endpoint2, generation, key: key2, mount: {
        ...folder,
        host: (0, import_node_os14.hostname)(),
        device: await this.device(),
        platform: process.platform,
        keyDigest: sha256(key2)
      } };
    }
    if (generation !== this.generation) throw new Error("L\u2019accesso a YED1Z \xE8 cambiato. Scegli di nuovo la cartella.");
    this.selection = selection;
    return selection.recommendation ?? { id, path: selection.mount.path };
  }
  async prepareDesktop(client) {
    secureEditorEndpoint(client.endpoint);
    const { generation, mount: folder, device } = await this.desktopScope();
    const key2 = (0, import_node_crypto16.randomBytes)(32).toString("hex"), keyDigest = sha256(key2);
    const mount = {
      ...folder,
      host: (0, import_node_os14.hostname)(),
      device,
      platform: process.platform,
      keyDigest
    };
    const pending = this.preference(client, "pending-" + keyDigest);
    await this.context.secrets.store(pending, key2);
    if (generation !== this.generation) {
      await this.context.secrets.delete(pending);
      throw new Error("L\u2019accesso a YED1Z \xE8 cambiato. Apri di nuovo la conversazione.");
    }
    return { id: (0, import_node_crypto16.randomBytes)(16).toString("hex"), generation, endpoint: client.endpoint, mount, key: key2 };
  }
  async prepare(client, selectionId) {
    const selected = this.selection;
    if (!selected || selected.id !== selectionId || selected.endpoint !== client.endpoint || !vscode5.workspace.isTrusted)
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
    if (!vscode5.workspace.isTrusted || !supportsLocalProjectFolders()) return;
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
    const digest5 = created ? selected.mount.keyDigest : registeredDigest ?? this.context.globalState.get(preference)?.keyDigest;
    let paired = false;
    if (digest5 && /^[a-f0-9]{64}$/u.test(digest5)) {
      let key2 = await this.context.secrets.get(preference);
      if (!key2 || sha256(key2) !== digest5) {
        key2 = digest5 === selected.mount.keyDigest ? selected.key : await this.context.secrets.get(this.preference(client, "pending-" + digest5));
        if (!key2) key2 = await this.context.secrets.get(preference);
      }
      if (key2 && sha256(key2) === digest5) {
        await this.context.secrets.store(preference, key2);
        await this.context.globalState.update(preference, { ...selected.mount, keyDigest: digest5 });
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
  // Keep an explicit automatic choice in this extension host. Never persist
  // it in settings or infer it from a project's default permissions.
  async prepareAutomatic(client, projectId, conversationId, selected) {
    secureEditorEndpoint(client.endpoint);
    const { path: path34, directoryIdentity: directoryIdentity2 } = selected ?? {};
    if (typeof path34 !== "string" || !path34 || path34.length > 4096 || path34.includes("\0"))
      throw new Error("Scegli una cartella prima di autorizzare i comandi automatici.");
    const proof = await this.connect(client, projectId);
    const connection = this.connections.get(projectId);
    if (!connection || connection.id !== proof.sessionId || !connection.mount.nativeShell && !connection.mount.commandSandbox || connection.mount.device !== await this.device())
      throw new Error("Ricollega la cartella su questo computer.");
    const { mount, turns } = connection;
    const folder = mount.deviceRoot ? await editorChatDirectory(mount, path34) : mount;
    if (!vscode5.workspace.isTrusted || connection.stop.signal.aborted || this.connections.get(projectId) !== connection || folder.path !== path34 || mount.deviceRoot && path34 === mount.path || (mount.deviceRoot || directoryIdentity2 !== void 0) && folder.directoryIdentity !== directoryIdentity2)
      throw new Error("La cartella della conversazione \xE8 cambiata. Verifica la destinazione prima di inviare.");
    const id = (0, import_node_crypto16.randomBytes)(16).toString("hex");
    const turn = { conversationId, path: path34, directoryIdentity: folder.directoryIdentity };
    if (turns.size >= 256) turns.delete(turns.keys().next().value);
    turns.set(id, turn);
    return {
      proof: { ...proof, automaticTurn: id },
      finish: (response) => {
        const run2 = response;
        if (run2?.queued !== true && !bindRun(turn, run2?.id)) turns.delete(id);
      }
    };
  }
  observeRun(projectId, runId, status) {
    if (typeof projectId !== "string" || typeof runId !== "string" || typeof status !== "string" || !["succeeded", "failed", "cancelled", "interrupted"].includes(status)) return;
    const turns = this.connections.get(projectId)?.turns;
    if (turns) {
      for (const [id, turn] of turns) if (turn.runId === runId) turns.delete(id);
    }
  }
  async connect(client, projectId) {
    if (!vscode5.workspace.isTrusted) throw new Error("Rendi attendibile la finestra di VS Code per lavorare sui file.");
    const generation = this.generation, lifetime = this.lifetime.signal;
    const assertCurrent = () => {
      if (generation !== this.generation || lifetime.aborted || !vscode5.workspace.isTrusted)
        throw new Error("L\u2019accesso a YED1Z \xE8 cambiato durante il collegamento. Riapri la conversazione.");
    };
    const preference = this.preference(client, projectId);
    const savedMount = this.context.globalState.get(preference), key2 = await this.context.secrets.get(preference);
    assertCurrent();
    if (!savedMount || !key2) throw new Error("Apri il progetto in VS Code sul computer che ha collegato la cartella, con la chiave del titolare.");
    const mount = { ...savedMount };
    if (mount.deviceRoot && !supportsLocalProjectFolders()) throw new Error("Apri il progetto in una finestra desktop locale.");
    const current = await selectedDirectory(mount.path, mount.deviceRoot);
    assertCurrent();
    if (current.path !== mount.path || current.directoryIdentity !== mount.directoryIdentity) throw new Error("La cartella del progetto \xE8 cambiata.");
    const proof = { path: mount.path, directoryIdentity: mount.directoryIdentity };
    const reuse = async (connection2) => {
      await connection2.ready;
      assertCurrent();
      if (connection2.endpoint !== client.endpoint || connection2.key !== key2 || connection2.mount.path !== proof.path || connection2.mount.directoryIdentity !== proof.directoryIdentity || connection2.stop.signal.aborted)
        throw new Error("Il collegamento della cartella \xE8 cambiato. Riapri la conversazione.");
      return { sessionId: connection2.id, key: key2, ...proof };
    };
    const started = this.connections.get(projectId);
    if (started) return reuse(started);
    if (mount.platform !== process.platform) throw new Error("Il sistema operativo \xE8 cambiato. Collega di nuovo la cartella da Questo PC.");
    mount.commandSandbox = await commandSandboxAvailable(AbortSignal.any([lifetime, AbortSignal.timeout(6e3)])).catch(() => false) ? COMMAND_SANDBOX : void 0;
    mount.nativeShell = !mount.commandSandbox && mount.device === await this.device() ? await editorNativeShell() : void 0;
    assertCurrent();
    if (mount.deviceRoot && !supportsLocalProjectFolders()) throw new Error("Apri il progetto in una finestra desktop locale.");
    const concurrent = this.connections.get(projectId);
    if (concurrent) return reuse(concurrent);
    const id = (0, import_node_crypto16.randomBytes)(16).toString("hex"), stop = new AbortController();
    const auth = { key: key2, session: id, commandSandbox: mount.commandSandbox ?? null, nativeShell: mount.nativeShell ?? null, filenameSearch: true, assetExport: true };
    const poll = { ...auth, automaticCommands: true, parallelReads: true };
    const ready = client.editorRequest(projectId, "poll", { ...poll, wait: false }, stop.signal).then(() => {
    });
    const connection = { id, key: key2, stop, ready, endpoint: client.endpoint, mount, turns: /* @__PURE__ */ new Map() };
    this.connections.set(projectId, connection);
    const reads = /* @__PURE__ */ new Set();
    const execute = async (job) => {
      const processJob = job.operation.kind === "process", jobStop = new AbortController();
      const consentMs = processJob && job.automaticTurn === void 0 && job.approvalDigest && mount.nativeShell && job.consentMs && Number.isSafeInteger(job.consentMs) && job.consentMs > 0 ? Math.min(job.consentMs, EDITOR_NATIVE_CONSENT_MS) : 0;
      const lifetime2 = job.operation.kind === "export-asset" ? 175e3 : job.operation.kind === "process" ? Math.min(MAX_PROCESS_MS, Math.max(50, processTimeout(job.operation))) + 15e3 + consentMs : 2e4;
      const remaining = Number.isSafeInteger(job.expiresAt) ? Math.max(0, job.expiresAt - Date.now()) : 0;
      const signal = AbortSignal.any([stop.signal, jobStop.signal, AbortSignal.timeout(Math.min(lifetime2, remaining))]);
      let confirmed = false, checking = false, awaitingConsent = false;
      const pulse = processJob || job.operation.kind === "export-asset" ? setInterval(() => {
        if (checking || !confirmed && !awaitingConsent || signal.aborted) return;
        const duringPrompt = awaitingConsent;
        checking = true;
        void (async () => {
          if (!vscode5.workspace.isTrusted) throw new Error("La finestra di VS Code non \xE8 pi\xF9 attendibile.");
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
        value2 = await executeEditorJob(mount, projectId, job, signal, async (proposal, recheck) => {
          assertCurrent();
          if (job.automaticTurn !== void 0) {
            if (!matchesAutomaticTurn(connection, job)) return false;
          } else if (processJob && mount.nativeShell) {
            awaitingConsent = consentMs > 0;
            try {
              if (!await nativeConsent(proposal.detail, signal, consentMs || lifetime2)) return false;
            } finally {
              awaitingConsent = false;
            }
          }
          signal.throwIfAborted();
          assertCurrent();
          await recheck();
          await client.editorRequest(projectId, "confirm", { ...auth, jobId: job.id }, signal);
          signal.throwIfAborted();
          assertCurrent();
          if (job.automaticTurn !== void 0 && !matchesAutomaticTurn(connection, job)) return false;
          confirmed = true;
        }, guardSettings, async (operation) => {
          const endpoint2 = "/api/media/" + operation.jobId + "/files/" + operation.file.name;
          if (!isMediaFile(endpoint2) || !confirmed) throw new Error("Esportazione non autorizzata.");
          assertCurrent();
          const response = await client.request("GET", endpoint2, void 0, signal);
          if (!response.ok) {
            await response.body?.cancel();
            throw new Error("File generato non disponibile.");
          }
          const bytes = await downloadBytes(response);
          assertCurrent();
          await client.editorRequest(projectId, "confirm", { ...auth, jobId: job.id, heartbeat: true }, signal);
          assertCurrent();
          return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        });
      } finally {
        if (pulse) clearInterval(pulse);
      }
      await client.editorRequest(projectId, "complete", { ...auth, jobId: job.id, value: value2 }, stop.signal);
    };
    void ready.then(async () => {
      while (!stop.signal.aborted && vscode5.workspace.isTrusted) {
        try {
          const { job } = await client.editorRequest(projectId, "poll", poll, stop.signal);
          if (!job) continue;
          if (concurrentEditorRead(job.operation) && !job.approvalDigest) {
            const work = execute(job).catch((error) => {
              if (error instanceof EditorConnectionDenied) stop.abort(error);
            }).finally(() => {
              reads.delete(work);
            });
            reads.add(work);
            if (reads.size >= EDITOR_READ_LIMIT) await Promise.race(reads);
          } else {
            await Promise.all(reads);
            await execute(job);
          }
        } catch (error) {
          if (stop.signal.aborted || error instanceof EditorConnectionDenied) break;
          await (0, import_promises32.setTimeout)(1e3, void 0, { signal: stop.signal }).catch(() => {
          });
        }
      }
    }).catch(() => {
    }).finally(() => {
      stop.abort();
      connection.turns.clear();
      if (this.connections.get(projectId) === connection) this.connections.delete(projectId);
      void client.editorRequest(projectId, "disconnect", auth, AbortSignal.timeout(4e3)).catch(() => {
      });
    });
    await ready;
    assertCurrent();
    return { sessionId: id, key: key2, ...proof };
  }
  dispose() {
    this.generation++;
    this.lifetime.abort(new Error("La sessione di YED1Z \xE8 stata chiusa."));
    this.lifetime = new AbortController();
    this.selection = void 0;
    this.desktopAccount = void 0;
    this.desktopChoice = void 0;
    for (const connection of this.connections.values()) {
      connection.turns.clear();
      connection.stop.abort();
    }
    this.connections.clear();
  }
};

// vscode/src/github-identity.ts
var vscode6 = __toESM(require("vscode"), 1);

// src/shared/git-identity.ts
var validGitLogin = (value2) => typeof value2 === "string" && value2.length <= 39 && /^[a-zA-Z0-9]+(?:[-_][a-zA-Z0-9]+)*$/u.test(value2);

// vscode/src/github-identity.ts
var import_node_crypto17 = require("node:crypto");
var digest3 = (value2) => (0, import_node_crypto17.createHash)("sha256").update(value2).digest("hex");
async function editorGitHubIdentity(input, endpoint2, storage, signal) {
  const { source: source3, expectedUserId, auto } = input ?? {};
  if (source3 !== "vscode" || typeof expectedUserId !== "string" || !/^[a-zA-Z0-9_-]{1,200}$/.test(expectedUserId) || typeof auto !== "boolean" || !vscode6.workspace.isTrusted)
    throw new Error("Verifica la sessione e apri una finestra attendibile di VS Code.");
  const owner = digest3(JSON.stringify([endpoint2, expectedUserId]));
  const ownerKey = (id) => "yed1z.github.owner." + digest3(id);
  try {
    const accounts = await vscode6.authentication.getAccounts("github");
    let account = accounts[0];
    if (auto) {
      if (accounts.length !== 1 || storage.get(ownerKey(account.id), owner) !== owner) return;
    } else if (accounts.length > 1) {
      const selected = await vscode6.window.showQuickPick(accounts.map((item) => ({ label: item.label, item })), {
        title: "YED1Z \xB7 GitHub",
        placeHolder: "Scegli un account GitHub per le tue chat private"
      });
      if (!selected) return;
      account = selected.item;
    }
    signal.throwIfAborted();
    const session = await vscode6.authentication.getSession(
      "github",
      ["read:user"],
      auto ? { silent: true, account } : { createIfNone: true, account }
    );
    if (!session || account && session.account.id !== account.id) return;
    const login = session.account.label;
    if (!validGitLogin(login)) throw new Error();
    signal.throwIfAborted();
    if (!vscode6.workspace.isTrusted) return;
    await storage.update(ownerKey(session.account.id), owner);
    return { source: source3, expectedUserId, auto, login };
  } catch {
    if (auto) return;
    throw new Error("Accesso GitHub non completato. Verifica gli account di VS Code.");
  }
}

// vscode/src/desktop-terminal.ts
var import_node_crypto18 = require("node:crypto");
var import_promises33 = require("node:fs/promises");
var import_node_module = require("node:module");
var import_node_os15 = require("node:os");
var import_node_path27 = __toESM(require("node:path"), 1);
var vscode7 = __toESM(require("vscode"), 1);
var MAX_RUNNING = 4;
var MAX_BUFFER = 256 * 1024;
var IDLE_TIMEOUT = 30 * 60 * 1e3;
var CLOSED_RETENTION = 5 * 60 * 1e3;
function terminalModule() {
  const root = vscode7.env.appRoot;
  if (root && import_node_path27.default.isAbsolute(root)) {
    const load = (0, import_node_module.createRequire)(import_node_path27.default.join(root, "package.json"));
    for (const dir of ["node_modules", "node_modules.asar", "node_modules.asar.unpacked"]) {
      try {
        const addon = load(import_node_path27.default.join(root, dir, "node-pty"));
        if (typeof addon.spawn === "function") return addon;
      } catch {
      }
    }
  }
  throw new Error("Il terminale integrato non \xE8 disponibile in questa installazione di VS Code. Apri il terminale nativo.");
}
function desktopShell(platform, detected, source3) {
  const windows2 = platform === "win32";
  const keys = new Map(Object.keys(source3).map((key2) => [windows2 ? key2.toUpperCase() : key2, key2]));
  const env9 = { TERM: "xterm-256color", COLORTERM: "truecolor" };
  for (const key2 of [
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
    const actual = keys.get(windows2 ? key2.toUpperCase() : key2);
    if (actual && source3[actual] !== void 0) env9[key2] = source3[actual];
  }
  const host2 = windows2 ? import_node_path27.default.win32 : import_node_path27.default.posix;
  const fallback = windows2 ? env9.ComSpec : env9.SHELL || "/bin/sh";
  const shell = host2.isAbsolute(detected || "") ? detected : fallback;
  if (!shell || !host2.isAbsolute(shell)) throw new Error("Configura una shell predefinita in VS Code.");
  return { shell, env: env9 };
}
function launch(cwd, cols, rows) {
  const { shell, env: env9 } = desktopShell(process.platform, vscode7.env.shell, process.env);
  return terminalModule().spawn(shell, [], { name: "xterm-256color", cwd, cols, rows, env: env9 });
}
async function childDirectory(root, relative) {
  if (relative === void 0 || relative === ".") return root;
  if (typeof relative !== "string" || relative.length > 4096 || !relative.split("/").every(validFolderName) || workbenchProtectedPath(relative)) throw new Error("Scegli una sottocartella del percorso attivo.");
  const cwd = import_node_path27.default.join(root, relative);
  if (await (0, import_promises33.realpath)(cwd) !== cwd || !(await (0, import_promises33.lstat)(cwd)).isDirectory()) throw new Error("La sottocartella \xE8 cambiata.");
  return cwd;
}
function readTarget(value2) {
  const { userId, path: path34, choiceId, conversationId } = value2 ?? {};
  const id = (v) => typeof v === "string" && /^[a-zA-Z0-9_-]{1,200}$/u.test(v);
  if (typeof userId === "string" && userId && typeof path34 === "string" && path34 && path34.length <= 4096) {
    if (id(choiceId) && conversationId === void 0) return { userId, path: path34, choiceId };
    if (id(conversationId) && choiceId === void 0) return { userId, path: path34, conversationId };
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
    clearTimeout(item.warning);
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
    clearTimeout(item.warning);
    item.warning = setTimeout(() => {
      if (!this.current(item)) {
        this.drop(item);
        return;
      }
      this.emit({
        id: 0,
        ownerId: item.target.userId,
        type: "terminal.idle",
        createdAt: (/* @__PURE__ */ new Date()).toISOString(),
        data: { sessionId: item.session.id }
      });
    }, IDLE_TIMEOUT - 12e4).unref();
    item.timer = setTimeout(() => {
      item.idleExpired = true;
      try {
        item.process.kill();
      } catch {
        this.drop(item);
      }
    }, IDLE_TIMEOUT).unref();
  }
  open(endpoint2, target2, cwd, cols, rows, standby) {
    const records = [...this.sessions.values()];
    if (records.filter((item2) => item2.session.status === "running").length >= MAX_RUNNING) {
      const idle = records.find((item2) => item2.standby && item2.endpoint === endpoint2 && item2.target.userId === target2.userId && item2.session.status === "running");
      if (!idle) throw new Error("Puoi aprire fino a quattro terminali su Questo PC. Chiudine uno per continuare.");
      this.drop(idle);
    }
    const closed = records.filter((item2) => item2.session.status === "closed");
    if (closed.length >= MAX_RUNNING) this.drop(closed[0]);
    const pty = launch(cwd, cols, rows);
    const now2 = (/* @__PURE__ */ new Date()).toISOString();
    const session = {
      id: "desktop-" + (0, import_node_crypto18.randomUUID)(),
      serverId: "desktop",
      serverLabel: (0, import_node_os15.hostname)(),
      kind: "local",
      cwd,
      cols,
      rows,
      status: "running",
      createdAt: now2,
      updatedAt: now2
    };
    const item = { standby, session, endpoint: endpoint2, target: target2, process: pty, checkedAt: Date.now(), buffer: "", pending: "", seq: 0, listeners: [] };
    this.sessions.set(session.id, item);
    this.idle(item);
    item.listeners.push(pty.onData((data) => {
      if (!this.current(item)) {
        this.drop(item);
        return;
      }
      if (item.session.status !== "running") return;
      this.idle(item);
      item.pending += data;
      if (item.pending.length >= 8192) this.flush(item);
      else item.flush ??= setTimeout(() => {
        if (this.current(item)) this.flush(item);
        else this.drop(item);
      }, 16);
    }), pty.onExit(({ exitCode, signal }) => {
      clearTimeout(item.timer);
      clearTimeout(item.warning);
      session.status = "closed";
      if (!this.current(item)) {
        this.drop(item);
        return;
      }
      this.flush(item);
      session.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      session.exitCode = exitCode;
      session.signal = signal ? String(signal) : null;
      if (item.idleExpired) session.closeReason = "idle";
      this.emit({
        id: 0,
        ownerId: target2.userId,
        type: "terminal.closed",
        createdAt: session.updatedAt,
        data: { sessionId: session.id, exitCode, signal: session.signal, ...session.closeReason && { closeReason: session.closeReason } }
      });
      item.timer = setTimeout(() => this.drop(item), CLOSED_RETENTION).unref();
    }));
    return { ...session };
  }
  async request(client, value2, action, message) {
    const target2 = readTarget(value2);
    const { endpoint: endpoint2 } = client, generation = this.generation;
    const matches2 = (item2) => item2.endpoint === endpoint2 && item2.target.userId === target2.userId && item2.target.choiceId === target2.choiceId && item2.target.conversationId === target2.conversationId && item2.target.path === target2.path;
    const check4 = () => {
      if (this.generation !== generation || !this.editor.desktopTargetCurrent(endpoint2, target2.userId, target2.choiceId))
        throw new Error("La sessione o la cartella di Questo PC \xE8 cambiata.");
    };
    for (const item2 of this.sessions.values()) if (!this.current(item2)) this.drop(item2);
    check4();
    const authorize = async () => {
      try {
        const directory = await this.editor.authorizeDesktopTarget(client, target2);
        check4();
        if (directory !== target2.path) throw new Error("La cartella del terminale \xE8 cambiata.");
        return directory;
      } catch (error) {
        if (generation === this.generation) {
          for (const item2 of this.sessions.values()) if (matches2(item2)) this.drop(item2);
        }
        throw error;
      }
    };
    if (action === "list") {
      await authorize();
      return { sessions: [...this.sessions.values()].filter(matches2).map((item2) => ({ ...item2.session })) };
    }
    if (action === "open") {
      const cwd = await childDirectory(await authorize(), message.relativePath);
      check4();
      if (message.reuse === true) {
        const running = [...this.sessions.values()].findLast((item2) => matches2(item2) && item2.session.status === "running" && item2.session.cwd === cwd);
        if (running) return { ...running.session };
      }
      return this.open(endpoint2, target2, cwd, size(message.cols, 10, 400, 100), size(message.rows, 4, 200, 30), message.reuse === true);
    }
    const item = typeof message.sessionId === "string" && this.sessions.get(message.sessionId);
    if (!item || !matches2(item)) throw new Error("Sessione terminale non disponibile per questa cartella.");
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
      item.standby = false;
      item.process.write(message.data);
      this.idle(item);
      return;
    }
    if (action === "resize") {
      const cols = size(message.cols, 10, 400, item.session.cols), rows = size(message.rows, 4, 200, item.session.rows);
      item.standby = false;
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
var import_node_fs13 = require("node:fs");
var import_promises34 = require("node:fs/promises");
var import_node_os16 = require("node:os");
var import_node_path28 = __toESM(require("node:path"), 1);
function portablePath(value2) {
  return value2.length <= 4096 && !workbenchProtectedPath(value2) && value2.split("/").every((part) => part && part !== "." && part !== ".." && !/[:\\\p{Cc}]/u.test(part) && (process.platform !== "win32" || !/[<>?"|*]|[. ]$/u.test(part) && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part)));
}
async function assertDesktopRoot(root) {
  if (workbenchProtectedPath(root) || root !== await (0, import_promises34.realpath)(root) || root === import_node_path28.default.parse(root).root)
    throw new Error("Scegli una cartella di lavoro valida.");
  if (process.platform === "win32") {
    const fromProfile = import_node_path28.default.relative(await (0, import_promises34.realpath)((0, import_node_os16.homedir)()), root);
    if (fromProfile === ".." || fromProfile.startsWith("..\\") || import_node_path28.default.isAbsolute(fromProfile))
      throw new Error("Seleziona una cartella nel tuo profilo di Windows.");
  }
}
async function desktopText(root, relativePath2) {
  if (typeof relativePath2 !== "string" || !portablePath(relativePath2) || explorerImageMime(relativePath2))
    throw new Error("Percorso del file non consentito per questa cartella.");
  await assertDesktopRoot(root);
  const workspace10 = new Workspace(root, AbortSignal.timeout(15e3));
  const content = await workspace10.read(relativePath2);
  return { path: relativePath2, content, sha256: sha256(content), bytes: Buffer.byteLength(content) };
}
async function desktopImage(root, relativePath2) {
  if (typeof relativePath2 !== "string" || !portablePath(relativePath2) || !explorerImageMime(relativePath2))
    throw new Error("Percorso immagine non consentito per questa cartella.");
  return workspaceImage(relativePath2, await readPreview(root, relativePath2));
}
async function desktopPreview(root, relativePath2, sha2562) {
  if (typeof relativePath2 !== "string" || !portablePath(relativePath2) || !previewMime(relativePath2) || !previewDigest(sha2562))
    throw new Error("Richiesta di anteprima non valida.");
  return workspacePreview(relativePath2, await readPreview(root, relativePath2), sha2562);
}
async function readPreview(root, relativePath2) {
  await assertDesktopRoot(root);
  const workspace10 = new Workspace(root, AbortSignal.timeout(15e3));
  return workspace10.readOutput(relativePath2).catch(() => {
    throw new Error("File non leggibile. Scegli un file fino a 8 MiB senza collegamenti.");
  });
}
async function desktopFiles(root, action, relativePath2, cursor) {
  if (typeof relativePath2 !== "string" || cursor !== void 0 && (action !== "list" || typeof cursor !== "string" || !/^[a-zA-Z0-9_-]{1,2048}$/u.test(cursor)))
    throw new Error("Richiesta Explorer non valida.");
  if (action === "locateOutput" && buildDirectory.test(relativePath2)) {
    await assertDesktopRoot(root);
    return { ...await locateFile(root, relativePath2, AbortSignal.timeout(15e3)), path: root, omitted: 0 };
  }
  if (action !== "find" && !(action === "list" && (relativePath2 === "" || relativePath2 === ".")) && !portablePath(relativePath2))
    throw new Error("Percorso non consentito per questa cartella.");
  await assertDesktopRoot(root);
  const signal = AbortSignal.timeout(15e3);
  if (action === "locate" && relativePath2.includes("/")) throw new Error("Indica solo il nome del file.");
  if (action === "locate" || action === "locatePath")
    return { ...await locateFile(root, relativePath2, signal), path: root, omitted: 0 };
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
  const workspace10 = new Workspace(root, signal);
  if (action === "open") {
    await workspace10.read(relativePath2);
    const file = await workspace10.resolve(relativePath2);
    if (file !== await (0, import_promises34.realpath)(file)) throw new Error("Il file \xE8 cambiato. Aggiorna la cartella.");
    const vscode12 = require("vscode");
    const document2 = await vscode12.workspace.openTextDocument(vscode12.Uri.file(file));
    await vscode12.window.showTextDocument(document2, { preview: true });
    return;
  }
  if (action !== "file" && action !== "directory") throw new Error("Azione Explorer non valida.");
  const name = import_node_path28.default.posix.basename(relativePath2);
  if (!validFolderName(name)) throw new Error("Inserisci un nome, senza percorso.");
  const directory = await workspace10.resolve(import_node_path28.default.posix.dirname(relativePath2));
  const parent = await (0, import_promises34.lstat)(directory);
  if (!parent.isDirectory() || parent.isSymbolicLink() || directory !== await (0, import_promises34.realpath)(directory))
    throw new Error("La cartella \xE8 cambiata. Aggiorna la vista.");
  const handle = process.platform === "linux" ? await (0, import_promises34.open)(directory, import_node_fs13.constants.O_RDONLY | import_node_fs13.constants.O_DIRECTORY | import_node_fs13.constants.O_NOFOLLOW) : void 0;
  try {
    if (handle) {
      const current = await handle.stat();
      if (current.dev !== parent.dev || current.ino !== parent.ino) throw new Error("La cartella \xE8 cambiata. Aggiorna la vista.");
    }
    const dest = import_node_path28.default.join(handle ? "/proc/self/fd/" + handle.fd : directory, name);
    if (action === "directory") await (0, import_promises34.mkdir)(dest, { mode: 448 });
    else await (await (0, import_promises34.open)(dest, "wx", 384)).close();
  } catch (reason) {
    if (reason.code === "EEXIST") throw new Error("Esiste gi\xE0 una voce con questo nome.");
    throw reason;
  } finally {
    await handle?.close();
  }
}

// vscode/src/chat-file.ts
var import_node_crypto19 = require("node:crypto");
var import_node_buffer = require("node:buffer");
var import_promises35 = require("node:fs/promises");
var import_node_path29 = __toESM(require("node:path"), 1);
var vscode8 = __toESM(require("vscode"), 1);
var failures = {
  chat_file_access: "La cartella o il file non sono accessibili in questa chat.",
  chat_file_missing: "Il file o la cartella non si trovano nel percorso indicato.",
  chat_file_preview: "Anteprima non disponibile per questo file.",
  chat_file: "Non \xE8 stato possibile aprire il file. Riprova."
};
var FileProblem = class extends Error {
  constructor(code) {
    super(failures[code]);
    this.code = code;
  }
  code;
};
function chatFileFailure(error) {
  const denied2 = !vscode8.workspace.isTrusted || ["EACCES", "EPERM"].includes(error?.code ?? "");
  const code = denied2 ? "chat_file_access" : error instanceof FileProblem ? error.code : "chat_file";
  return { code, error: failures[code] };
}
function validDestination(value2) {
  return value2.length <= 4096 && value2.split("/").every((part) => /^(?:build|dist)$/i.test(part) || portablePath(part));
}
var validId = (id) => typeof id === "string" && /^[a-zA-Z0-9_-]{1,200}$/u.test(id);
function position(value2) {
  if (value2 === void 0) return;
  if (typeof value2 !== "number" || !Number.isSafeInteger(value2) || value2 < 1 || value2 > 2147483647)
    throw new Error("Posizione non valida.");
  return value2 - 1;
}
async function serverLocation(root, relativePath2, directory, serverId, readPage) {
  const location = relativePath2;
  const listChildren = directory;
  const parent = listChildren ? location : import_node_path29.default.posix.dirname(location);
  const absolute = import_node_path29.default.posix.join(root, location);
  let cursor;
  for (let page = 0; page < 100; page++) {
    const listing = await readPage(parent, cursor);
    if (listing?.path !== import_node_path29.default.posix.join(root, parent) || serverId && listing.serverId !== serverId || !Array.isArray(listing.entries))
      throw new FileProblem("chat_file_access");
    if (listChildren) {
      const names = listing.entries.filter((e) => !e.restriction && portablePath(e.name) && !e.name.includes("/") && e.path === import_node_path29.default.posix.join(absolute, e.name)).map((e) => e.name + (e.kind === "directory" ? "/" : ""));
      if (listing.nextCursor) names.push("\u2026 Altre voci disponibili sul server.");
      return { location, kind: "directory", content: [absolute + "/", "", ...names].join("\n") };
    }
    const entry = listing.entries.find((e) => e.path === absolute && e.name === import_node_path29.default.posix.basename(location));
    if (entry) {
      if (entry.kind !== "file" || entry.restriction)
        throw new FileProblem("chat_file_access");
      return { location, kind: entry.kind, content: absolute + "\n\nAnteprima non disponibile per questo file sul server." };
    }
    if (!listing.nextCursor) throw new FileProblem("chat_file_missing");
    cursor = listing.nextCursor;
  }
  throw new FileProblem("chat_file_preview");
}
async function serverDestination(client, data, project, chat, target2, relativePath2, directory, check4) {
  const scope = chat.serverScope;
  const recorded = scope?.serverId ?? chat.serverId ?? project.serverId;
  const registrations = data.registeredServers ?? [];
  const server = recorded ? registrations.find((item) => item.id === recorded) : registrations.find((item) => item.id === "configured:" + project.targetId) ?? registrations.find((item) => item.targetId === project.targetId);
  const execution = data.executionContexts?.find((item) => item.projectId === project.id && item.target?.id === project.targetId);
  const proof = scope ?? project.serverDirectory;
  const root = proof?.path ?? execution?.directory;
  if (!project.targetId || chat.editorChatFolder || root !== target2.path || !import_node_path29.default.posix.isAbsolute(root) || scope && (scope.targetId !== project.targetId || scope.projectWorkspace !== (project.workspace ?? ".") || project.serverDirectory && scope.machineIdentity !== project.serverDirectory.machineIdentity) || [scope?.serverId, chat.serverId, project.serverId].some((id) => id !== void 0 && id !== target2.serverId) || server?.id !== target2.serverId || server && (!server.canBrowse || server.targetId !== project.targetId || !["configured", "verified"].includes(server.state) || proof && server.observation && (proof.machineIdentity !== server.observation.machineIdentity || proof.path === server.observation.path && proof.directoryIdentity !== server.observation.directoryIdentity)))
    throw new FileProblem("chat_file_access");
  const base = server ? "/api/workbench/servers/" + encodeURIComponent(server.id) : "/api/projects/" + project.id;
  const signal = AbortSignal.timeout(35e3);
  async function read(operation, relative, cursor) {
    check4();
    const params = operation === "files/find" ? new URLSearchParams({ q: relative, view: "explorer", locate: "exact", ...server && { path: target2.path } }) : new URLSearchParams({
      path: server ? import_node_path29.default.posix.join(target2.path, relative) : relative,
      ...operation !== "file" && { view: "explorer" },
      ...cursor && { cursor }
    });
    const response = await client.request("GET", base + "/" + operation + "?" + params, void 0, signal);
    const value2 = await boundedJson(response);
    check4();
    if (response.ok && value2) return value2;
    if (response.status === 401 || response.status === 403) throw new FileProblem("chat_file_access");
    if (operation !== "file" && response.status === 400 && value2?.code === "DIRECTORY")
      throw new FileProblem("chat_file_missing");
    if (response.status === 404 && ["PATH_NOT_FOUND", "FILE_NOT_FOUND", "ENOENT", "ENOTDIR"].includes(value2?.code ?? ""))
      throw new FileProblem("chat_file_missing");
    if (operation === "file" && [413, 415].includes(response.status) && ["FILE_ENCODING", "FILE_LIMIT", "IMAGE_FORMAT", "IMAGE_LIMIT"].includes(value2?.code ?? "")) return;
    if ([413, 415, 500, 502].includes(response.status)) throw new FileProblem("chat_file_preview");
    throw new FileProblem("chat_file");
  }
  const identity2 = proof?.machineIdentity ?? server?.observation?.machineIdentity ?? (server?.kind === "local" ? data.coordinatorMachineIdentity : void 0);
  const mountedAt = async (absolute2) => {
    const folder = editorFolderForFile(absolute2);
    return folder && identity2 && identity2 === await editorMachineIdentity().catch(() => void 0) ? folder : void 0;
  };
  if (buildDirectory.test(relativePath2)) {
    const match = await read("files/find", relativePath2);
    const absolute2 = import_node_path29.default.posix.join(root, relativePath2);
    if (match?.rootPath !== root || !Array.isArray(match.entries)) throw new FileProblem("chat_file_access");
    const kind = directory ? "directory" : "file";
    if (!match.entries.some((entry) => entry.path === absolute2 && entry.kind === kind && !entry.restriction))
      throw new FileProblem("chat_file_missing");
    const mounted2 = await mountedAt(absolute2);
    if (mounted2) return { root, relativePath: relativePath2, identity: proof?.directoryIdentity, server: { mounted: mounted2, kind } };
    return { remote: { path: absolute2 + ".txt", content: absolute2 + "\n\nCartella protetta. Percorso verificato senza leggere il contenuto." } };
  }
  const file = directory || !portablePath(relativePath2) || binaryFile.test(relativePath2) ? void 0 : await read("file", relativePath2);
  if (!file) {
    const { location, kind, content } = await serverLocation(
      root,
      relativePath2,
      directory,
      server?.id,
      (relative, cursor) => read(server ? "tree" : "files", relative, cursor)
    );
    const absolute2 = import_node_path29.default.posix.join(root, location);
    const mounted2 = await mountedAt(absolute2);
    if (mounted2) return { root, relativePath: location, identity: proof?.directoryIdentity, server: { mounted: mounted2, kind } };
    return { remote: { path: absolute2 + ".txt", content } };
  }
  const absolute = import_node_path29.default.posix.join(root, relativePath2);
  const image = explorerImageMime(relativePath2);
  if (file?.path !== absolute || typeof file.content !== "string" || file.mediaMime !== void 0 || (image ? file.imageMime !== image || !file.bytes || explorerImageBytes(file.content, image) !== file.bytes : file.imageMime !== void 0 || file.content.includes("\0") || file.bytes > MAX_FILE_BYTES || Buffer.byteLength(file.content) !== file.bytes) || sha256(image ? Buffer.from(file.content, "base64") : file.content) !== file.sha256)
    throw new Error("File non disponibile.");
  const mounted = await mountedAt(absolute);
  if (mounted) return { root, relativePath: relativePath2, identity: proof?.directoryIdentity, server: { mounted, kind: "file", digest: file.sha256 } };
  return { remote: file };
}
async function nativeEntry(root, relativePath2) {
  let file = root;
  const parts = relativePath2.split("/");
  for (const [index, part] of parts.entries()) {
    file = import_node_path29.default.join(file, part);
    const info = await (0, import_promises35.lstat)(file).catch((error) => {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") throw new FileProblem("chat_file_missing");
      throw new FileProblem("chat_file_access");
    });
    if (info.isSymbolicLink() || !info.isDirectory() && (!info.isFile() || info.nlink !== 1))
      throw new FileProblem("chat_file_access");
    if (index + 1 < parts.length && !info.isDirectory()) throw new FileProblem("chat_file_missing");
    if (index + 1 === parts.length) {
      const canonical2 = await (0, import_promises35.realpath)(file);
      if (import_node_path29.default.relative(file, canonical2) !== "") throw new FileProblem("chat_file_access");
      return { file: canonical2, info };
    }
  }
  throw new FileProblem("chat_file_access");
}
async function nativeDestination({ root, relativePath: relativePath2, identity: identity2, server, directory }) {
  if (!runsOnEditorHost() || root !== await (0, import_promises35.realpath)(root) || root === import_node_path29.default.parse(root).root || identity2 && directoryIdentity(await (0, import_promises35.lstat)(root)) !== identity2) throw new FileProblem("chat_file_access");
  const { file, info } = await nativeEntry(root, relativePath2);
  if (directory && !info.isDirectory()) throw new FileProblem("chat_file_missing");
  if (server && info.isDirectory() !== (server.kind === "directory")) throw new FileProblem("chat_file_access");
  const image = explorerImageMime(relativePath2);
  let reveal = !!server && !server.digest || info.isDirectory() || !portablePath(relativePath2) || binaryFile.test(file) || info.size > (image ? MAX_PREVIEW_BYTES : MAX_FILE_BYTES);
  if (!reveal) {
    const workspace10 = new Workspace(root, AbortSignal.timeout(15e3));
    const bytes = await workspace10.readOutput(relativePath2);
    if (bytes.length !== info.size || server && sha256(bytes) !== server.digest)
      throw new FileProblem("chat_file_access");
    reveal = image ? explorerImageBytes(bytes.toString("base64"), image) !== bytes.length : bytes.includes(0) || !(0, import_node_buffer.isUtf8)(bytes);
  }
  if (server?.digest && reveal) throw new FileProblem("chat_file_preview");
  const after = await nativeEntry(root, relativePath2);
  if (file !== after.file || info.dev !== after.info.dev || info.ino !== after.info.ino || info.ctimeMs !== after.info.ctimeMs || identity2 && identity2 !== directoryIdentity(await (0, import_promises35.lstat)(root)) || server && editorFolderForFile(file)?.toString() !== server.mounted.toString())
    throw new FileProblem("chat_file_access");
  const mounted = server?.mounted ?? editorFolderForFile(file);
  const remote = mounted ?? currentEditorFolder()?.uri;
  const local = vscode8.Uri.file(file);
  const uri = remote?.scheme === "vscode-remote" ? remote.with({ path: local.path, query: "", fragment: "" }) : local;
  return { uri, reveal, mounted: !!mounted };
}
var ChatFiles = class {
  // Virtual documents only resolve during the explicit click that obtained this snapshot.
  pending = /* @__PURE__ */ new Map();
  provider;
  presentation = Promise.resolve();
  dispose() {
    this.provider?.dispose();
    this.pending.clear();
  }
  async snapshot(file) {
    this.provider ??= vscode8.workspace.registerTextDocumentContentProvider("yed1z-file", {
      provideTextDocumentContent: (uri2) => this.pending.get(uri2.toString())
    });
    const uri = vscode8.Uri.from({ scheme: "yed1z-file", authority: (0, import_node_crypto19.randomUUID)(), path: file.path });
    this.pending.set(uri.toString(), file.content);
    try {
      return await vscode8.workspace.openTextDocument(uri);
    } finally {
      this.pending.delete(uri.toString());
    }
  }
  async open(client, sessions, request2, currentView) {
    const { relativePath: relativePath2 } = request2;
    const target2 = request2.target;
    const line = position(request2.line), column = position(request2.column);
    if (!target2 || !validId(target2.userId) || !validId(target2.projectId) || !validId(target2.conversationId) || target2.serverId !== void 0 && (typeof target2.serverId !== "string" || !/^(?:configured:)?[a-zA-Z0-9_-]{1,200}$/u.test(target2.serverId)) || typeof target2.path !== "string" || !target2.path || workbenchProtectedPath(target2.path) || typeof relativePath2 !== "string" || !validDestination(relativePath2) || column !== void 0 && line === void 0)
      throw new FileProblem("chat_file_access");
    secureEditorEndpoint(client.endpoint);
    const access5 = sessions.chatAccess(client.endpoint, target2.userId);
    const check4 = () => {
      if (!access5() || !currentView()) throw new FileProblem("chat_file_access");
    };
    check4();
    const data = await client.fileContext(target2.conversationId);
    check4();
    const chat = data?.conversations?.find((item) => item.id === target2.conversationId);
    const project = data?.projects?.find((item) => item.id === target2.projectId);
    if (data?.user?.id !== target2.userId || !project || !chat || chat.ownerId !== target2.userId || chat.projectId !== project.id)
      throw new FileProblem("chat_file_access");
    let destination;
    if (project.editorFolder) {
      if (!["admin", "operator"].includes(data.user.role) || project.ownerId !== target2.userId || project.targetId || project.serverId || target2.serverId || chat.serverId || chat.serverScope || !project.editorFolder.deviceRoot && chat.editorChatFolder || (chat.editorChatFolder?.path ?? project.editorFolder.path) !== target2.path)
        throw new FileProblem("chat_file_access");
      const folder = project.editorFolder.deviceRoot ? await sessions.desktopChatFolder(client, project, chat) : await sessions.connect(client, project.id);
      if (folder.path !== target2.path) throw new FileProblem("chat_file_access");
      check4();
      destination = { root: folder.path, relativePath: relativePath2, identity: folder.directoryIdentity, directory: request2.directory === true };
    } else {
      destination = await serverDestination(client, data, project, chat, target2, relativePath2, request2.directory === true, check4);
    }
    check4();
    const opening = this.presentation.then(async () => {
      check4();
      const result2 = await this.present(destination, line, column, check4);
      check4();
      return result2;
    });
    this.presentation = opening.then(() => {
    }, () => {
    });
    return opening;
  }
  async present(target2, line, column, check4) {
    const destination = "remote" in target2 ? target2 : await nativeDestination(target2);
    check4();
    if ("uri" in destination) {
      const { uri, mounted, reveal } = destination;
      if (mounted) {
        try {
          await vscode8.commands.executeCommand("revealInExplorer", uri);
        } catch (error) {
          if (reveal) throw error;
        }
        check4();
      }
      if (reveal) {
        if (!mounted) {
          await vscode8.commands.executeCommand("workbench.view.explorer");
          check4();
          void vscode8.window.showInformationMessage("Per selezionare questa voce in VS Code, aggiungi la cartella della chat all\u2019area di lavoro.");
          return;
        }
        return { revealed: true };
      }
      if (explorerImageMime(uri.path)) {
        await vscode8.commands.executeCommand("vscode.open", uri, { preview: true });
        return;
      }
    }
    const remote = "remote" in destination ? destination.remote : void 0;
    if (remote?.imageMime) {
      const panel = vscode8.window.createWebviewPanel(
        "yed1z.image",
        import_node_path29.default.posix.basename(remote.path),
        vscode8.ViewColumn.Active,
        { enableScripts: false, localResourceRoots: [] }
      );
      const nonce = (0, import_node_crypto19.randomUUID)();
      panel.webview.html = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'nonce-` + nonce + `'"><style nonce="` + nonce + '">body{display:grid;place-items:center;margin:0;height:100vh}img{max-width:100%;max-height:100vh}</style><img alt="YED1Z" src="data:' + remote.imageMime + ";base64," + remote.content + '">';
      return;
    }
    const document2 = "uri" in destination ? await vscode8.workspace.openTextDocument(destination.uri) : await this.snapshot(destination.remote);
    check4();
    const start = line !== void 0 ? document2.validatePosition(new vscode8.Position(line, column ?? 0)) : void 0;
    await vscode8.window.showTextDocument(document2, { preview: true, selection: start && new vscode8.Range(start, start) });
  }
};

// vscode/src/desktop-upload.ts
var import_promises37 = require("node:fs/promises");
var import_node_path31 = __toESM(require("node:path"), 1);

// src/execution/upload-file.ts
var import_node_crypto20 = require("node:crypto");
var import_node_fs14 = require("node:fs");
var import_promises36 = require("node:fs/promises");
var import_node_path30 = __toESM(require("node:path"), 1);

// src/shared/explorer-upload.ts
var MAX_EXPLORER_UPLOAD_BYTES = 5 * 1024 * 1024;

// src/execution/upload-file.ts
function assertUploadDestination(parent, name) {
  assert(
    typeof parent === "string" && parent.length <= 4096 && import_node_path30.default.isAbsolute(parent) && import_node_path30.default.resolve(parent) === parent && !/[\0\r\n]/u.test(parent) && Buffer.from(parent).toString() === parent && (process.platform === "win32" || !parent.includes("\\")),
    400,
    "UPLOAD_NAME",
    "Select an absolute folder from Explorer."
  );
  assert(validFolderName(name) && Buffer.byteLength(name) <= 255 && Buffer.from(name).toString() === name && import_node_path30.default.join(parent, name).length <= 4096, 400, "UPLOAD_NAME", "Choose a single portable filename.");
  assert(!workbenchProtectedPath(import_node_path30.default.join(parent, name)), 403, "PROTECTED_PATH", "This location is protected.");
}
function parseUpload(input) {
  const { parent, name, content } = input;
  assert(Object.keys(input).every((key2) => ["parent", "name", "content"].includes(key2)) && typeof parent === "string" && typeof name === "string" && typeof content === "string", 400, "UPLOAD_DATA", "Invalid upload request.");
  assertUploadDestination(parent, name);
  assert(content.length <= 4 * Math.ceil(MAX_EXPLORER_UPLOAD_BYTES / 3), 413, "UPLOAD_SIZE", "The file exceeds 5 MiB.");
  const bytes = Buffer.from(content, "base64");
  assert(bytes.length <= MAX_EXPLORER_UPLOAD_BYTES, 413, "UPLOAD_SIZE", "The file exceeds 5 MiB.");
  assert(bytes.toString("base64") === content, 400, "UPLOAD_DATA", "Expected canonical base64.");
  return { parent, name, bytes, sha256: sha256(bytes) };
}
var changed2 = () => new AppError(409, "WORKSPACE_CHANGED", "The destination changed. Refresh Explorer.");
var conflict = () => new AppError(409, "FILE_EXISTS", "An entry with that name already exists.");
var failed = () => new AppError(409, "UPLOAD_FAILED", "Could not save this file. Check the destination and permissions.");
async function createUploadFile(parent, name, bytes, digest5, assertWritable, signal) {
  assertUploadDestination(parent, name);
  assert(
    Buffer.isBuffer(bytes) && bytes.length <= MAX_EXPLORER_UPLOAD_BYTES && sha256(bytes) === digest5,
    400,
    "UPLOAD_DATA",
    "The uploaded file does not match the authorized bytes."
  );
  signal?.throwIfAborted();
  const identity2 = async () => {
    const entry = await (0, import_promises36.lstat)(parent).catch(() => void 0);
    if (!entry?.isDirectory() || entry.isSymbolicLink() || await (0, import_promises36.realpath)(parent).catch(() => void 0) !== parent) throw changed2();
    return directoryIdentity(entry);
  };
  const original = await identity2();
  const check4 = async () => {
    await assertWritable();
    if (await identity2() !== original) throw changed2();
    signal?.throwIfAborted();
  };
  await check4();
  const directory = process.platform === "linux" ? await (0, import_promises36.open)(parent, import_node_fs14.constants.O_RDONLY | import_node_fs14.constants.O_DIRECTORY | import_node_fs14.constants.O_NOFOLLOW).catch(() => {
    throw changed2();
  }) : void 0;
  const base = directory ? "/proc/self/fd/" + directory.fd : parent;
  const temporary = import_node_path30.default.join(base, ".yed1z-upload-" + (0, import_node_crypto20.randomUUID)() + ".tmp"), destination = import_node_path30.default.join(base, name);
  let published = false;
  try {
    if (directory && directoryIdentity(await directory.stat()) !== original) throw changed2();
    const exists = await (0, import_promises36.lstat)(destination).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (exists) throw conflict();
    const file = await (0, import_promises36.open)(temporary, "wx+", 384);
    try {
      const inode = await file.stat();
      const owns = async (location) => {
        const current = await (0, import_promises36.lstat)(location).catch(() => void 0);
        return current?.isFile() && current.dev === inode.dev && current.ino === inode.ino;
      };
      try {
        await file.writeFile(bytes, { signal });
        await file.sync();
        await check4();
        const verified = Buffer.alloc(bytes.length);
        let offset = 0;
        while (offset < verified.length) {
          const { bytesRead } = await file.read(verified, offset, verified.length - offset, offset);
          if (!bytesRead) throw failed();
          offset += bytesRead;
        }
        if (sha256(verified) !== digest5) throw failed();
        const ready = await file.stat();
        if (ready.nlink !== 1 || ready.size !== bytes.length || !await owns(temporary) || await identity2() !== original) throw changed2();
        signal?.throwIfAborted();
        await (0, import_promises36.link)(temporary, destination).catch((error) => {
          if (error.code === "EEXIST") throw conflict();
          throw error;
        });
        published = true;
        if (!await owns(destination) || await identity2() !== original) throw changed2();
        return { path: import_node_path30.default.join(parent, name), bytes: bytes.length, sha256: digest5 };
      } finally {
        if (await owns(temporary)) await (0, import_promises36.unlink)(temporary);
      }
    } finally {
      await file.close();
    }
  } catch (error) {
    if (published) throw new AppError(409, "UPLOAD_UNCERTAIN", "The file was linked but confirmation failed. Refresh Explorer before retrying.");
    if (error instanceof AppError) throw error;
    throw failed();
  } finally {
    await directory?.close().catch(() => {
    });
  }
}

// vscode/src/desktop-upload.ts
async function desktopDirectory(root, relative) {
  if (typeof relative !== "string" || relative !== "" && !portablePath(relative))
    throw new Error("Percorso di destinazione non consentito.");
  await assertDesktopRoot(root);
  const parent = await new WorkspaceReader(root, AbortSignal.timeout(1e4)).resolve(relative || ".");
  const info = await (0, import_promises37.lstat)(parent);
  if (!info.isDirectory() || info.isSymbolicLink() || parent !== import_node_path31.default.resolve(root, String(relative)))
    throw new Error("Scegli una cartella di destinazione valida.");
  return { parent, identity: directoryIdentity(info) };
}
async function desktopUpload(root, relative, name, content, current, settings, expectedIdentity) {
  const changed3 = () => new Error("La cartella \xE8 cambiata. Aggiorna la vista.");
  if (!current()) throw changed3();
  const { parent, identity: identity2 } = await desktopDirectory(root, relative);
  if (expectedIdentity && expectedIdentity !== identity2) throw changed3();
  const input = parseUpload({ parent, name, content });
  if (!portablePath(input.name)) throw new Error("Nome file non valido.");
  const check4 = async () => {
    if (!current() || (await desktopDirectory(root, relative)).identity !== identity2) throw changed3();
    const guard2 = settings();
    if (guard2.enableFolderGuard || guard2.requireIsolatedCommands || guard2.protectedFolders.length)
      await checkEditorMutation(editorProtection(guard2.protectedFolders), import_node_path31.default.join(parent, input.name));
    if (!current()) throw changed3();
  };
  return createUploadFile(parent, input.name, input.bytes, input.sha256, check4);
}

// vscode/src/explorer-upload.ts
var vscode9 = __toESM(require("vscode"), 1);
var import_node_crypto21 = require("node:crypto");
var import_node_path32 = __toESM(require("node:path"), 1);

// vscode/src/upload-picker.ts
function uploadPicker(bridge, en, limit, hasFiles, extract) {
  const input = document.querySelector("input");
  const zone = document.querySelector("main");
  const button = document.querySelector("button");
  const list = document.querySelector("ul");
  const status = document.getElementById("upload-status");
  const progress = document.querySelector("progress");
  const text = (it, english) => en ? english : it;
  const uncertain = text("Caricamento non confermato. Controlla la cartella.", "Upload not confirmed. Check the folder.");
  let sequence = 0;
  let waiting;
  window.addEventListener("message", (event) => {
    if (event.data?.id === sequence && typeof event.data?.ok === "boolean") waiting?.(event.data);
  });
  function write(file, content) {
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => resolve({ id, ok: false, error: uncertain }), 12e4);
      waiting = (reply) => {
        window.clearTimeout(timer);
        resolve(reply);
      };
      try {
        bridge.postMessage({ id, name: file.name, content });
      } catch (error) {
        window.clearTimeout(timer);
        reject(error);
      }
    });
  }
  function read(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) progress.value = event.loaded / event.total;
      };
      reader.onerror = reader.onabort = () => reject(Error(text("Lettura non riuscita", "Read failed")));
      reader.onload = () => {
        const content = String(reader.result).split(",")[1];
        if (content?.length !== 4 * Math.ceil(file.size / 3)) reject(Error(text("Lettura non riuscita", "Read failed")));
        else resolve(content);
      };
      reader.readAsDataURL(file.slice());
    });
  }
  async function send(files) {
    if (button.disabled) return;
    progress.hidden = true;
    list.replaceChildren();
    status.classList.remove("error");
    if (!files?.length) {
      status.classList.add("error");
      status.textContent = text("Trascina solo file leggibili, senza cartelle.", "Drop readable files only, without folders.");
      return;
    }
    button.disabled = true;
    let confirmed = 0;
    let unconfirmed = false;
    for (const [index, file] of files.entries()) {
      const row = list.appendChild(document.createElement("li"));
      const label = index + 1 + "/" + files.length + " \xB7 " + file.name;
      row.textContent = file.name + " \u2026";
      progress.hidden = false;
      progress.max = 1;
      progress.value = 0;
      status.textContent = text("Lettura", "Reading") + " " + label;
      try {
        if (file.size > limit) throw Error(text("Supera 5 MiB", "Over 5 MiB"));
        const content = await read(file);
        progress.removeAttribute("value");
        status.textContent = text("Caricamento", "Uploading") + " " + label + " \xB7 " + text("Attendo conferma", "Awaiting confirmation");
        unconfirmed = true;
        const reply = await write(file, content);
        if (reply.conflict) unconfirmed = false;
        if (!reply.ok || reply.bytes !== file.size) throw Error(reply.error || uncertain);
        unconfirmed = false;
        confirmed++;
        row.textContent = file.name + " \xB7 " + text("Caricato", "Uploaded") + " \xB7 " + reply.bytes + " B";
      } catch (e) {
        row.className = "error";
        row.textContent = file.name + " \xB7 " + (e instanceof Error ? e.message : text("Errore", "Failed"));
        if (unconfirmed) break;
      } finally {
        waiting = void 0;
      }
    }
    progress.max = files.length;
    progress.value = confirmed;
    status.classList.toggle("error", confirmed < files.length);
    status.textContent = text("File caricati ", "Files uploaded ") + confirmed + "/" + files.length + (unconfirmed ? " \xB7 " + uncertain : "");
    button.disabled = false;
  }
  button.onclick = () => input.click();
  input.onchange = () => {
    const files = Array.from(input.files || []);
    input.value = "";
    if (files.length) void send(files);
  };
  function over(event) {
    if (!hasFiles(event.dataTransfer)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = button.disabled ? "none" : "copy";
    zone.classList.toggle("over", !button.disabled);
  }
  window.addEventListener("dragenter", over, true);
  window.addEventListener("dragover", over, true);
  window.addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) zone.classList.remove("over");
  }, true);
  window.addEventListener("drop", (event) => {
    zone.classList.remove("over");
    if (!event.dataTransfer || !hasFiles(event.dataTransfer)) return;
    event.preventDefault();
    event.stopPropagation();
    void send(extract(event.dataTransfer));
  }, true);
}

// web/workbench/file-drop.ts
function hasDraggedFiles(data) {
  return !!data && (!!data.files?.length || Array.from(data.types ?? []).some((type) => /^(?:files|application\/x-moz-file)$/i.test(type)) || Array.from(data.items ?? []).some((item) => item.kind === "file"));
}
function droppedFiles(data) {
  const items = Array.from(data.items ?? []).filter((item) => item.kind === "file");
  const files = Array.from(data.files ?? []);
  try {
    for (const item of items) {
      if (item.webkitGetAsEntry?.()?.isDirectory) return;
    }
    if (files.length < items.length) {
      files.length = 0;
      for (const item of items) {
        const file = item.getAsFile?.();
        if (!file) return;
        files.push(file);
      }
    }
  } catch {
    return;
  }
  if (!files.length || files.some((file) => file.webkitRelativePath)) return;
  return files;
}

// vscode/src/explorer-upload.ts
async function openUploadPanel(uri, client) {
  const en = !vscode9.env.language.startsWith("it");
  const text = (italian, english) => en ? english : italian;
  const trusted = () => vscode9.workspace.isTrusted && runsOnEditorHost();
  const folder = uri ? vscode9.workspace.getWorkspaceFolder(uri) : currentEditorFolder();
  if (!folder || !trusted() || !["file", "vscode-remote"].includes(folder.uri.scheme))
    throw Error(text("Apri una cartella attendibile in VS Code.", "Open a trusted folder in VS Code."));
  const root = folder.uri.fsPath;
  const relative = uri ? import_node_path32.default.relative(root, uri.fsPath).split(import_node_path32.default.sep).join("/") : "";
  const directory = await desktopDirectory(root, relative);
  const account = async () => {
    const gateway = await client();
    const user = (await gateway.fileContext())?.user;
    if (!user || !["admin", "operator"].includes(user.role)) throw Error(text("Accesso operatore richiesto.", "Operator access required."));
    return [gateway.endpoint, user.id].join("\n");
  };
  const operator = await account();
  let closed = false, writing = false;
  const current = () => !closed && trusted() && vscode9.workspace.getWorkspaceFolder(folder.uri)?.uri.toString() === folder.uri.toString();
  if (!current()) throw Error(text("Cartella non disponibile.", "Folder unavailable."));
  const title = text("Carica file", "Upload file");
  const panel = vscode9.window.createWebviewPanel(
    "yed1z.uploadFile",
    "YED1Z \xB7 " + title,
    vscode9.ViewColumn.Active,
    { enableScripts: true, localResourceRoots: [], retainContextWhenHidden: true }
  );
  panel.onDidDispose(() => {
    closed = true;
  });
  panel.webview.onDidReceiveMessage(async (message) => {
    if (!Number.isSafeInteger(message?.id) || writing || closed) return;
    writing = true;
    let reply;
    try {
      if (!current() || await account() !== operator) throw Error(text("Destinazione cambiata.", "Destination changed."));
      const result2 = await desktopUpload(root, relative, message.name, message.content, current, guardSettings, directory.identity);
      reply = { id: message.id, ok: true, bytes: result2.bytes };
    } catch (error) {
      const conflict2 = error instanceof AppError && error.code === "FILE_EXISTS";
      const problem = conflict2 ? text("Il file esiste gi\xE0. Scegli un altro nome.", "The file already exists. Choose a different name.") : text("Caricamento non confermato. Controlla la cartella.", "Upload not confirmed. Check the folder.");
      reply = { id: message.id, ok: false, error: problem, conflict: conflict2 };
    } finally {
      writing = false;
    }
    if (!closed) await panel.webview.postMessage(reply);
  });
  const nonce = (0, import_node_crypto21.randomBytes)(18).toString("hex");
  const location = directory.parent.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  panel.webview.html = `<!doctype html><html lang="${en ? "en" : "it"}"><head>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'">
<style nonce="${nonce}">
body {max-width:640px;margin:6vh auto;padding:0 20px}
h1 {font-size:1.55em;font-weight:550}
code {overflow-wrap:anywhere;display:block;margin:10px 0 24px;color:var(--vscode-descriptionForeground)}
main {text-align:center;padding:32px 16px;border:1px dashed var(--vscode-descriptionForeground);border-radius:8px}
.over {background:var(--vscode-list-dropBackground);border-color:var(--vscode-focusBorder)}
p {color:var(--vscode-descriptionForeground)}
button {cursor:pointer;border:none;border-radius:4px;padding:8px 18px;font:inherit;color:var(--vscode-button-foreground);background:var(--vscode-button-background)}
button:hover {background:var(--vscode-button-hoverBackground)}
button:disabled {opacity:.6}
#upload-status {margin:14px 0 6px;overflow-wrap:anywhere}
progress {accent-color:var(--vscode-progressBar-background);width:100%;height:8px}
ul {padding:0;list-style:none}li {padding:7px 0;overflow-wrap:anywhere}.error {color:var(--vscode-errorForeground)}
</style></head><body><h1>${title}</h1><code>${location}</code>
<main><strong>${text("Trascina qui i file", "Drop files here")}</strong>
<p>${text("Fino a 5 MiB per file. I file esistenti vengono conservati.", "Up to 5 MiB per file. Existing files are kept.")}</p>
<button type="button">${text("Scegli un file", "Choose a file")}</button><input type="file" hidden></main>
<div id="upload-status" role="status" aria-atomic="true"></div>
<progress aria-labelledby="upload-status" hidden></progress><ul></ul><script nonce="${nonce}">(${uploadPicker.toString()})(acquireVsCodeApi(),${en},${MAX_EXPLORER_UPLOAD_BYTES},${hasDraggedFiles.toString()},${droppedFiles.toString()})</script></body></html>`;
}

// vscode/src/desktop-git.ts
var import_promises38 = require("node:fs/promises");
var import_node_path33 = __toESM(require("node:path"), 1);
function matches(repo, directory) {
  return repo.rootUri.scheme === "file" && import_node_path33.default.relative(directory, repo.rootUri.fsPath) === "";
}
async function headReference(directory, signal) {
  const file = await (0, import_promises38.lstat)(import_node_path33.default.join(directory, "HEAD"));
  if (!file.isFile() || file.nlink !== 1 || file.size > 512) return;
  const value2 = (await new Workspace(directory, signal).read("HEAD")).trimEnd();
  const branch = /^ref: refs\/heads\/([^\s\p{Cc}]{1,250})$/u.exec(value2)?.[1];
  if (branch) return { branch };
  if (/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(value2)) return { commit: value2 };
}
async function desktopGit(host2, root, action, repositoryId, current, location) {
  if (action !== "scan" && (action !== "sourceControl" && action !== "openFolder" || typeof repositoryId !== "string" || !/^[a-f0-9]{64}$/u.test(repositoryId))) throw new Error("Richiesta Git non valida.");
  const check4 = () => {
    if (!current() || !host2.workspace.isTrusted || host2.env.remoteName) throw new Error("Verifica la connessione a Questo PC.");
  };
  check4();
  await assertDesktopRoot(root);
  const signal = AbortSignal.timeout(15e3);
  const identity2 = directoryIdentity(await (0, import_promises38.lstat)(root));
  if (location !== void 0 && (typeof location !== "string" || location !== "." && !portablePath(location)))
    throw new Error("Percorso Git non valido.");
  let result2;
  if (action !== "scan" && location !== void 0) {
    const directory = await new Workspace(root, signal).resolve(location);
    result2 = { rootPath: root, truncated: false, entries: [{ path: directory, kind: "directory", name: import_node_path33.default.basename(directory) }] };
  } else {
    const scan2 = await executeWorkbenchRead({
      target: { id: "desktop", nodeId: "editor", kind: "local", workspaceRoot: root, commands: [] },
      signal,
      approve: async () => false,
      operation: { kind: "scan-workbench", repositories: true, cursor: location }
    });
    result2 = scan2.data;
  }
  check4();
  if (result2.rootPath !== root) throw new Error("La cartella \xE8 cambiata. Aggiorna i repository.");
  let git4;
  try {
    const extension = await host2.extensions.getExtension("vscode.git")?.activate();
    if (extension?.enabled) git4 = extension.getAPI(1);
  } catch {
  }
  const entries2 = [];
  let truncated = result2.truncated;
  for (const item of result2.entries) {
    signal.throwIfAborted();
    const directory = item.path, uri = host2.Uri.file(directory), markerPath = import_node_path33.default.join(directory, ".git");
    const folder = await (0, import_promises38.lstat)(directory).catch(() => void 0);
    const marker = await (0, import_promises38.lstat)(markerPath).catch(() => void 0);
    if (!folder?.isDirectory() || !marker || !marker.isDirectory() && !marker.isFile() || await (0, import_promises38.realpath)(markerPath).catch(() => void 0) !== markerPath) {
      truncated = true;
      continue;
    }
    const id = sha256(JSON.stringify([directory, directoryIdentity(folder), directoryIdentity(marker)]));
    const active = git4?.repositories.find((repo) => matches(repo, directory));
    const inWorkspace = !!host2.workspace.getWorkspaceFolder(uri);
    const open12 = active || git4 && inWorkspace && marker.isDirectory() ? "sourceControl" : "openFolder";
    if (action !== "scan") {
      if (id !== repositoryId || action !== open12) continue;
      check4();
      if (action === "openFolder") {
        await host2.commands.executeCommand("vscode.openFolder", uri, { forceNewWindow: true }).then(void 0, () => {
          throw new Error("Impossibile aprire la cartella in VS Code.");
        });
      } else {
        const repo = active ?? await git4?.openRepository(uri).catch(() => void 0);
        if (!repo || !matches(repo, directory)) throw new Error("VS Code non ha aperto il repository selezionato.");
        check4();
        await host2.commands.executeCommand("workbench.view.scm").then(void 0, () => {
          throw new Error("Controllo codice sorgente non disponibile in questa finestra.");
        });
      }
      return;
    }
    const relativePath2 = import_node_path33.default.relative(root, directory).split(import_node_path33.default.sep).join("/") || ".";
    const entry = { id, name: item.name, relativePath: relativePath2, action: open12 };
    if (active) {
      const { HEAD, indexChanges, workingTreeChanges, mergeChanges, untrackedChanges } = active.state;
      const files = new Set([indexChanges, workingTreeChanges, mergeChanges, untrackedChanges ?? []].flatMap((changes) => changes.map((change) => change.uri.fsPath)));
      if (files.size || HEAD) entry.changedFiles = files.size;
      entry.branch = HEAD?.name;
      entry.commit = HEAD?.commit;
      entry.ahead = HEAD?.ahead;
      entry.behind = HEAD?.behind;
    } else if (marker.isDirectory()) {
      Object.assign(entry, await headReference(markerPath, signal).catch(() => void 0));
    }
    entries2.push(entry);
  }
  check4();
  if (action !== "scan") throw new Error("Il repository \xE8 cambiato. Aggiorna e selezionalo di nuovo.");
  if (identity2 !== directoryIdentity(await (0, import_promises38.lstat)(root))) throw new Error("La cartella \xE8 cambiata. Aggiorna i repository.");
  check4();
  return { rootPath: root, directoryIdentity: identity2, entries: entries2, truncated, gitAvailable: !!git4, nextCursor: result2.nextCursor };
}

// vscode/src/media.ts
var import_node_crypto22 = require("node:crypto");
var import_promises39 = require("node:fs/promises");
var import_node_os17 = require("node:os");
var import_node_path34 = __toESM(require("node:path"), 1);
var vscode10 = __toESM(require("vscode"), 1);
async function chooseDestination(job) {
  const single = job.outputs.length === 1;
  const file = job.outputs[0];
  const extension = import_node_path34.default.extname(file.name).slice(1);
  const base = currentEditorFolder()?.uri ?? vscode10.Uri.file((0, import_node_os17.homedir)());
  let selected;
  if (single) {
    selected = await vscode10.window.showSaveDialog({
      title: "YED1Z \xB7 Salva",
      saveLabel: "Salva",
      defaultUri: vscode10.Uri.joinPath(base, file.name),
      filters: { [extension.toUpperCase()]: [extension] }
    });
  } else {
    const folders = await vscode10.window.showOpenDialog({
      title: "YED1Z \xB7 Scegli la cartella di destinazione",
      openLabel: "Salva " + job.outputs.length + " file",
      defaultUri: base,
      canSelectFiles: false,
      canSelectFolders: true,
      canSelectMany: false
    });
    if (folders && folders.length > 1) throw new Error("Scegli una sola cartella.");
    selected = folders?.[0];
  }
  if (!selected) return;
  if (selected.scheme !== "file" || selected.authority || !import_node_path34.default.isAbsolute(selected.fsPath))
    throw new Error("Seleziona una destinazione locale.");
  const folder = single ? import_node_path34.default.dirname(selected.fsPath) : selected.fsPath;
  const name = import_node_path34.default.basename(selected.fsPath);
  const destination = single && !import_node_path34.default.extname(name) ? name + "." + extension : name;
  if (single && (!validFolderName(destination) || import_node_path34.default.extname(destination).toLowerCase() !== "." + extension))
    throw new Error("Scegli un nome valido e mantieni l\u2019estensione ." + extension + ".");
  const stat4 = await (0, import_promises39.lstat)(folder);
  if (!stat4.isDirectory()) throw new Error("Seleziona una cartella senza collegamenti.");
  const root = await (0, import_promises39.realpath)(folder);
  const identity2 = directoryIdentity(stat4);
  const unchanged2 = async () => await (0, import_promises39.realpath)(folder) === root && directoryIdentity(await (0, import_promises39.lstat)(root)) === identity2;
  return { root, unchanged: unchanged2, destination, names: single ? [destination] : job.outputs.map((item) => item.name) };
}
async function saveMedia(client, manifest, signal) {
  const check4 = () => {
    signal.throwIfAborted();
    if (!vscode10.workspace.isTrusted || vscode10.env.remoteName || vscode10.env.uiKind === vscode10.UIKind.Web)
      throw new Error("Apri una finestra locale e attendibile di VS Code.");
  };
  check4();
  if (!isMediaManifest(manifest)) throw new Error("Manifest non disponibile.");
  const response = await client.request("GET", manifest, void 0, signal);
  const job = await boundedJson(response);
  if (!response.ok || job?.job_id !== manifest.slice("/api/media/".length) || job.status !== "succeeded" || !Array.isArray(job.outputs) || !job.outputs.length || job.outputs.length > 32)
    throw new Error("Manifest non disponibile.");
  const names = /* @__PURE__ */ new Set();
  let total = 0;
  for (const file of job.outputs) {
    if (!validFolderName(file?.name) || !isMediaFile(manifest + "/files/" + file.name) || names.has(file.name.toLowerCase()) || !Number.isSafeInteger(file.bytes) || file.bytes < 1 || !/^[a-f0-9]{64}$/.test(file.sha256) || (total += file.bytes) > 64 * 1024 ** 2)
      throw new Error("File del manifest non valido o esportazione troppo grande.");
    names.add(file.name.toLowerCase());
  }
  check4();
  const target2 = await chooseDestination(job);
  check4();
  if (!target2) return;
  const files = [];
  for (const file of job.outputs) {
    check4();
    const output2 = await client.request("GET", manifest + "/files/" + file.name, void 0, signal);
    if (!output2.ok) {
      await output2.body?.cancel();
      throw new Error("Download non riuscito.");
    }
    const bytes = await downloadBytes(output2);
    if (file.bytes !== bytes.length || file.sha256 !== (0, import_node_crypto22.createHash)("sha256").update(bytes).digest("hex"))
      throw new Error("Il contenuto scaricato non corrisponde al manifest.");
    files.push(bytes);
  }
  const created = [];
  const verify2 = async () => {
    if (!await target2.unchanged()) throw new Error("La cartella di destinazione \xE8 cambiata.");
    check4();
  };
  try {
    try {
      for (const name of target2.names) {
        await verify2();
        const file = import_node_path34.default.join(target2.root, name);
        const handle = await (0, import_promises39.open)(file, "wx", 384);
        const record2 = { file, identity: "", handle };
        created.push(record2);
        record2.identity = directoryIdentity(await handle.stat());
      }
      for (const [index, { file, identity: identity2, handle }] of created.entries()) {
        await verify2();
        const stat4 = await (0, import_promises39.lstat)(file);
        if (!stat4.isFile() || stat4.nlink !== 1 || directoryIdentity(stat4) !== identity2)
          throw new Error("Il file di destinazione \xE8 cambiato.");
        await handle.writeFile(files[index], { signal });
      }
      await verify2();
      for (const [index, { file, identity: identity2 }] of created.entries()) {
        const stat4 = await (0, import_promises39.lstat)(file);
        if (directoryIdentity(stat4) !== identity2 || stat4.nlink !== 1 || stat4.size !== files[index].length)
          throw new Error("Salvataggio non verificabile. Controlla la cartella di destinazione.");
      }
    } finally {
      await Promise.all(created.map((item) => item.handle.close()));
    }
  } catch (error) {
    for (const item of created) {
      if (!await target2.unchanged().catch(() => false)) break;
      const stat4 = await (0, import_promises39.lstat)(item.file).catch(() => void 0);
      if (stat4 && directoryIdentity(stat4) === item.identity) await (0, import_promises39.unlink)(item.file).catch(() => {
      });
    }
    if (error.code === "EEXIST")
      throw new Error("Il file esiste gi\xE0. Scegli un nuovo nome o un\u2019altra cartella.");
    throw error;
  }
  return target2.destination;
}

// vscode/src/vsix-update.ts
var import_node_crypto23 = require("node:crypto");
var import_promises40 = require("node:fs/promises");
var import_node_path35 = require("node:path");
var import_consumers = require("node:stream/consumers");
var import_node_util6 = require("node:util");
var import_yauzl = __toESM(require_yauzl(), 1);
var source2 = "https://raw.githubusercontent.com/0xfunboy/yed1z/";
var sha2 = (bytes) => (0, import_node_crypto23.createHash)("sha256").update(bytes).digest("hex");
var digest4 = /^[a-f0-9]{64}$/u;
var revision2 = /^[a-f0-9]{40}$/u;
var maxArchive = 32 << 20;
var hour = 36e5;
function verify(condition) {
  if (!condition) throw new Error("Verifica del pacchetto YED1Z non riuscita.");
}
async function download(url, limit, signal) {
  const response = await fetch(url, {
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    signal,
    referrerPolicy: "no-referrer"
  });
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Risposta senza contenuto.");
  const chunks = [];
  let size2 = 0;
  try {
    verify(response.status === 200 && !response.redirected && Number(response.headers.get("content-length")) <= limit);
    for (; ; ) {
      const { done, value: value2 } = await reader.read();
      if (done) return Buffer.concat(chunks, size2);
      size2 += value2.byteLength;
      verify(size2 <= limit);
      chunks.push(value2);
    }
  } finally {
    await reader.cancel().catch(() => void 0);
  }
}
function versionParts(version) {
  verify(typeof version === "string");
  const match = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:-rc\.(\d{1,6}))?$/u.exec(version);
  verify(match);
  return [+match[1], +match[2], +match[3], match[4] ? +match[4] : Infinity];
}
async function release(host2, signal) {
  const data = JSON.parse((await download(source2 + "main/release/manifest.json", 256 << 10, signal)).toString("utf8"));
  const published = data.artifactPublication;
  verify(data.schema === 3 && data.repository === "https://github.com/0xfunboy/yed1z" && data.branch === "main" && data.editorProduct === "YED1Z");
  if (data.deployment?.status !== "qualified-live" || data.ci?.status !== "success") return;
  const { version, vsix, vsixBytes: bytes, vsixSha256: hash2, runtimeArtifactDigest: runtime } = data;
  const time = Date.parse(data.generatedAt);
  verify(data.deployment.verificationRecordedAfterPublication === true && published?.status === "qualified" && typeof published.commit === "string" && revision2.test(published.commit) && data.ci.commit === published.commit && typeof data.sourceRevision === "string" && revision2.test(data.sourceRevision) && published.sourceCommit === data.sourceRevision && typeof runtime === "string" && digest4.test(runtime) && published.runtimeArtifactDigest === runtime && Number.isFinite(time) && time <= Date.now() + 5 * 6e4 && typeof hash2 === "string" && digest4.test(hash2) && Number.isSafeInteger(bytes) && bytes > 0 && bytes <= maxArchive);
  const old = versionParts(host2.version), next = versionParts(version);
  const change = next.findIndex((value2, i) => value2 !== old[i]);
  if (change >= 0 && next[change] < old[change]) return;
  verify(vsix === "artifacts/yed1z-" + version + ".vsix");
  return { version, bytes, hash: hash2, runtime, time, url: source2 + published.commit + "/" + vsix };
}
function packageIdentity(bytes, version) {
  const pkg = JSON.parse(bytes.toString("utf8"));
  verify(pkg.name === "haloforge" && pkg.publisher === "funboy" && pkg.version === version && pkg.main === "./dist/extension.cjs" && pkg.extensionKind?.length === 1 && pkg.extensionKind[0] === "workspace");
  delete pkg.__metadata;
  return pkg;
}
async function matchesInstalled(host2, bytes, version) {
  const archive = await (0, import_yauzl.fromBufferPromise)(bytes, { strictFileNames: true });
  const names = /* @__PURE__ */ new Set();
  let total = 0, same2 = host2.version === version, verifiedPackage = false;
  try {
    for await (const entry of archive.eachEntry()) {
      const key2 = entry.fileName.toLowerCase();
      total += entry.uncompressedSize;
      verify(!names.has(key2) && names.size < 256 && total <= 128 << 20 && entry.uncompressedSize <= maxArchive && (entry.externalFileAttributes >>> 16 & 61440) !== 40960);
      names.add(key2);
      if (entry.fileName === "extension.vsixmanifest" || entry.fileName === "[Content_Types].xml") continue;
      verify(/^extension\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/u.test(entry.fileName));
      const name = entry.fileName.slice("extension/".length);
      if (!same2 && name !== "package.json") continue;
      const content = await (0, import_consumers.buffer)(await archive.openReadStreamPromise(entry));
      const installed = same2 ? await (0, import_promises40.readFile)((0, import_node_path35.join)(host2.folder, name)).catch(() => void 0) : void 0;
      if (name === "package.json") {
        const identity2 = packageIdentity(content, version);
        verifiedPackage = true;
        same2 = !!installed && (0, import_node_util6.isDeepStrictEqual)(packageIdentity(installed, host2.version), identity2);
      } else if (!installed?.equals(content)) same2 = false;
    }
    verify(verifiedPackage && names.has("extension/dist/extension.cjs") && names.has("extension/web/app.js") && names.has("extension.vsixmanifest"));
    return same2;
  } finally {
    archive.close();
  }
}
async function receipt2(file) {
  const bytes = await (0, import_promises40.readFile)(file, "utf8").catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (bytes === void 0) return;
  const result2 = JSON.parse(bytes);
  verify(Number.isFinite(result2.time) && digest4.test(result2.hash) && typeof result2.attempted === "boolean");
  return result2;
}
async function record(file, value2) {
  const temp = file + "." + (0, import_node_crypto23.randomUUID)();
  await (0, import_promises40.writeFile)(temp, JSON.stringify(value2), { flag: "wx", mode: 384 });
  await (0, import_promises40.rename)(temp, file);
}
async function check3(host2, manual) {
  const signal = AbortSignal.any([host2.signal, AbortSignal.timeout(9e4)]);
  const file = (0, import_node_path35.join)(host2.storage, "release.json");
  const previous = await receipt2(file);
  const next = await release(host2, signal);
  if (!next || previous && (previous.time > next.time || previous.time === next.time && previous.hash !== next.hash))
    return "unavailable";
  if (!manual && previous?.hash === next.hash) return previous.attempted ? "pending" : "current";
  const bytes = await download(next.url, next.bytes, signal);
  verify(bytes.length === next.bytes && sha2(bytes) === next.hash);
  const entry = { time: next.time, hash: next.hash, attempted: false };
  if (await matchesInstalled(host2, bytes, next.version)) {
    await record(file, entry);
    return "current";
  }
  if (!manual && host2.version === next.version) {
    const installed = JSON.parse(await (0, import_promises40.readFile)((0, import_node_path35.join)(host2.folder, "package.json"), "utf8"));
    if (installed.__metadata?.installedTimestamp > next.time) return "unavailable";
  }
  const health = JSON.parse((await download("https://yed1z.ai/health", 64 << 10, signal)).toString("utf8"));
  if (health.ok !== true || health.version !== next.version || health.artifactDigest !== next.runtime) return "unavailable";
  const directory = await (0, import_promises40.mkdtemp)((0, import_node_path35.join)(host2.storage, "vsix-"));
  try {
    const vsix = (0, import_node_path35.join)(directory, "yed1z.vsix");
    await (0, import_promises40.writeFile)(vsix, bytes, { flag: "wx", mode: 384 });
    if (!host2.permitted() || signal.aborted) return "disabled";
    await record(file, { ...entry, attempted: true });
    if (!host2.permitted() || signal.aborted) {
      if (previous) await record(file, previous);
      else await (0, import_promises40.rm)(file);
      return "disabled";
    }
    try {
      if (await host2.install(vsix) === false) return "failed";
    } catch {
      return "failed";
    }
    return "installed";
  } finally {
    await (0, import_promises40.rm)(directory, { recursive: true, force: true });
  }
}
async function checkForUpdate(host2, manual) {
  if (!host2.permitted() || host2.signal.aborted) return "disabled";
  await (0, import_promises40.mkdir)(host2.storage, { recursive: true, mode: 448 });
  const lock = (0, import_node_path35.join)(host2.storage, "update.lock");
  try {
    await (0, import_promises40.mkdir)(lock);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    if (Date.now() - (await (0, import_promises40.stat)(lock)).mtimeMs < hour) return "busy";
    await (0, import_promises40.rmdir)(lock);
    await (0, import_promises40.mkdir)(lock);
  }
  try {
    return await check3(host2, manual);
  } finally {
    await (0, import_promises40.rmdir)(lock);
  }
}

// vscode/src/updates.ts
function supported(code, context) {
  return context.extensionMode === code.ExtensionMode.Production && code.env.uiKind === code.UIKind.Desktop && context.extension.id === "funboy.haloforge" && context.extension.packageJSON.__metadata?.source !== "gallery" && (!code.env.remoteName || context.extension.extensionKind === code.ExtensionKind.Workspace) && ["file", "vscode-remote", "vscode-userdata"].includes(context.globalStorageUri.scheme) && code.workspace.isTrusted;
}
function automaticUpdates(code) {
  const personal = code.workspace.getConfiguration("yed1z").inspect("autoUpdate")?.globalValue;
  const extensions2 = code.workspace.getConfiguration("extensions");
  const mode = extensions2.get("autoUpdate");
  return (personal === void 0 || personal === true) && extensions2.get("autoCheckUpdates") !== false && (mode === true || mode === "on" || mode === "onlyEnabledExtensions");
}
function registerUpdates(code, context) {
  const stop = new AbortController();
  let timer;
  const permitted = (manual) => !stop.signal.aborted && supported(code, context) && (manual || automaticUpdates(code));
  async function run2(manual) {
    if (!permitted(manual)) {
      if (manual) void code.window.showWarningMessage("Apri il VSIX di YED1Z in una finestra attendibile di VS Code sul computer o sul server da aggiornare.");
      return;
    }
    const result2 = await checkForUpdate({
      folder: context.extensionPath,
      storage: context.globalStorageUri.fsPath,
      version: context.extension.packageJSON.version,
      signal: stop.signal,
      permitted: () => permitted(manual),
      install: (file) => code.commands.executeCommand("workbench.extensions.installExtension", code.Uri.file(file))
    }, manual).catch(() => "error");
    if (!permitted(manual)) return;
    if (result2 === "installed") {
      const reload = "Ricarica finestra";
      const choice = await code.window.showInformationMessage(
        "YED1Z aggiornato. Ricarica la finestra quando hai finito di lavorare per attivare la nuova versione.",
        reload
      );
      if (choice === reload && !stop.signal.aborted) await code.commands.executeCommand("workbench.action.reloadWindow");
    } else if (result2 === "failed") {
      void code.window.showWarningMessage("VS Code non ha confermato l\u2019installazione. Riavvia l\u2019editor e riprova con \xABYED1Z: Cerca e installa aggiornamenti\xBB.");
    } else if (manual) {
      if (result2 === "current") void code.window.showInformationMessage("YED1Z \xE8 aggiornato.");
      else if (result2 === "busy") void code.window.showInformationMessage("Un\u2019altra finestra sta gi\xE0 verificando gli aggiornamenti di YED1Z.");
      else if (result2 === "unavailable") void code.window.showInformationMessage("Nessuna versione pi\xF9 recente confermata in produzione. Riprova pi\xF9 tardi.");
      else void code.window.showWarningMessage("Aggiornamento YED1Z sospeso. Controlla l\u2019accesso a GitHub e yed1z.ai, poi riprova.");
    }
  }
  function schedule(delay4 = 15e3) {
    clearTimeout(timer);
    if (!permitted(false)) return;
    timer = setTimeout(() => {
      schedule(4 * 36e5);
      void run2(false).catch(() => void 0);
    }, delay4);
    timer.unref();
  }
  context.subscriptions.push(
    code.commands.registerCommand("yed1z.update", () => run2(true)),
    code.workspace.onDidGrantWorkspaceTrust(() => schedule()),
    code.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("yed1z.autoUpdate") || event.affectsConfiguration("extensions.autoUpdate") || event.affectsConfiguration("extensions.autoCheckUpdates")) schedule();
    }),
    { dispose() {
      stop.abort();
      clearTimeout(timer);
    } }
  );
  schedule();
}

// vscode/src/extension.ts
var portal = "https://yed1z.ai";
var keyName = (endpoint2) => "yed1z.gateway." + (0, import_node_crypto24.createHash)("sha256").update(endpoint2).digest("hex");
var GatewayNotConfigured = class extends Error {
};
function connectionProblem(endpoint2) {
  if (vscode11.env.remoteName && /^(?:localhost|127(?:\.\d+){3}|\[::1\])$/.test(new URL(endpoint2).hostname)) {
    return "Il gateway locale non risponde sulla macchina remota. Puoi collegarti direttamente a yed1z.ai.";
  }
  return endpoint2 === portal ? "VS Code non riesce a raggiungere yed1z.ai. Controlla la connessione e riprova." : "Il gateway configurato non risponde. Riprova o scegli un\u2019altra connessione.";
}
var CommandView = class {
  view;
  requests = /* @__PURE__ */ new Map();
  stream;
  configurePromise;
  context;
  hostSubscription;
  hostRequest = 0;
  editorSessions;
  chatFiles = new ChatFiles();
  chatFileRequest = 0;
  terminalRequest = 0;
  panelLifetime = new AbortController();
  folderOpen;
  nativeTerminals = new NativeTerminals();
  terminals;
  constructor(context) {
    this.context = context;
    this.editorSessions = new EditorSessions(context);
    this.terminals = new DesktopTerminals(this.editorSessions, (event) => {
      void this.post({ type: "desktop-terminal-event", event });
    });
    this.hostSubscription = vscode11.workspace.onDidChangeWorkspaceFolders(() => {
      void this.postHost();
    });
    const activeEditor = vscode11.window.onDidChangeActiveTextEditor?.(() => {
      void this.postHost();
    });
    if (activeEditor) context.subscriptions.push(activeEditor);
    const trust = vscode11.workspace.onDidGrantWorkspaceTrust?.(() => {
      void this.postHost();
    });
    if (trust) context.subscriptions.push(trust);
    const github = vscode11.authentication?.onDidChangeSessions?.((event) => {
      if (event.provider.id === "github") void this.post({ type: "github-session-changed" });
    });
    if (github) context.subscriptions.push(github);
    const secretChanges = context.secrets.onDidChange?.((event) => {
      if (event.key === keyName(this.endpoint())) {
        this.resetHandoffs();
        this.terminals.dispose();
        this.editorSessions.dispose();
      }
    });
    if (secretChanges) context.subscriptions.push(secretChanges);
  }
  endpoint() {
    return this.context.globalState.get("yed1z.endpoint", portal);
  }
  post(message) {
    return this.view?.webview.postMessage(message);
  }
  async postHost() {
    const request2 = ++this.hostRequest;
    const view = this.view;
    if (!view) return;
    const folders = (vscode11.workspace.workspaceFolders ?? []).map((folder) => ({
      name: folder.name,
      path: ["file", "vscode-remote"].includes(folder.uri.scheme) ? folder.uri.fsPath : folder.uri.path,
      scheme: folder.uri.scheme
    }));
    const workspace10 = folders.map((folder) => folder.name).join(", ");
    const host2 = vscode11.env.remoteName ? `Host remoto (${vscode11.env.remoteName})` : "Host locale";
    let machine;
    try {
      machine = (0, import_node_os18.hostname)();
    } catch {
    }
    const activeFolder = currentEditorFolder()?.uri.fsPath;
    const identity2 = vscode11.workspace.isTrusted && runsOnEditorHost() && (vscode11.env.remoteName === "ssh-remote" || supportsLocalProjectFolders()) ? await editorMachineIdentity().catch(() => void 0) : void 0;
    const context = {
      endpoint: this.endpoint(),
      host: host2,
      workspace: workspace10,
      scope: "editor",
      folders,
      trusted: vscode11.workspace.isTrusted,
      workspaceHost: runsOnEditorHost(),
      ...identity2 ? { editorMachineIdentity: identity2 } : {},
      ...supportsLocalProjectFolders() ? { localFolderPicker: true } : {},
      ...await this.editorSessions.desktop().catch(() => void 0),
      ...activeFolder ? { activeFolder } : {},
      ...machine ? { machine } : {},
      ...vscode11.env.remoteName ? { remoteName: vscode11.env.remoteName } : {}
    };
    if (request2 === this.hostRequest && this.view === view) return this.post({ type: "host-context", ...context });
  }
  async resolveWebviewView(view) {
    if (this.view && this.view !== view) {
      this.view = void 0;
      this.abortAll();
    }
    this.view = view;
    const assets = vscode11.Uri.joinPath(this.context.extensionUri, "web");
    const subscription = view.webview.onDidReceiveMessage((raw2) => {
      if (this.view === view) void this.message(raw2);
    });
    view.onDidDispose(() => {
      subscription.dispose();
      if (this.view === view) {
        this.view = void 0;
        this.abortAll();
      }
    });
    view.webview.options = { enableScripts: true, localResourceRoots: [assets] };
    const raw = Buffer.from(await vscode11.workspace.fs.readFile(vscode11.Uri.joinPath(assets, "index.html"))).toString("utf8");
    const nonce = (0, import_node_crypto24.randomBytes)(18).toString("base64");
    const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${view.webview.cspSource} data:; media-src data:; font-src ${view.webview.cspSource}; style-src ${view.webview.cspSource}; style-src-attr 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'none'; form-action 'none'; base-uri 'none';">`;
    view.webview.html = raw.replace(/<meta\s+http-equiv=["']Content-Security-Policy["'][^>]*>/gi, "").replace(/<head(?:\s[^>]*)?>/i, (match) => match + csp).replace(/(href|src)="(?:\/|\.\/)?(?:assets\/|web\/)?(app\.js|style\.css|favicon\.svg|logo\.png)(\?v=[a-f0-9]{16})?"/g, (_all, attribute, file, version) => `${attribute}="${view.webview.asWebviewUri(vscode11.Uri.joinPath(assets, file))}${version ?? ""}"`).replace(/<script\b/g, `<script nonce="${nonce}"`);
  }
  resetHandoffs() {
    ++this.hostRequest;
    ++this.chatFileRequest;
    ++this.terminalRequest;
    this.nativeTerminals.clear();
    this.panelLifetime.abort();
    this.panelLifetime = new AbortController();
    this.folderOpen = void 0;
  }
  abortAll() {
    this.resetHandoffs();
    this.terminals.dispose();
    for (const controller of this.requests.values()) controller.abort();
    this.requests.clear();
    this.stream?.abort();
    this.stream = void 0;
  }
  nextFolderOpen() {
    this.folderOpen?.abort();
    this.folderOpen = new AbortController();
    return AbortSignal.any([this.panelLifetime.signal, this.folderOpen.signal]);
  }
  async client() {
    const endpoint2 = this.endpoint(), token = await this.context.secrets.get(keyName(endpoint2));
    if (!token) throw new GatewayNotConfigured("Accedi a YED1Z con la tua chiave personale.");
    return new GatewayClient(endpoint2, token);
  }
  async openDesktopRoot(path34, signal) {
    const opened = await openVerifiedProjectFolder(await this.editorSessions.desktopPath(path34), signal);
    if (!signal.aborted && opened === "unchanged") await vscode11.commands.executeCommand("workbench.view.explorer");
    return opened;
  }
  async openProjectFolder(value2, signal) {
    if (typeof value2 !== "string" || !/^[a-zA-Z0-9_-]{1,200}$/u.test(value2)) throw new Error("Progetto non valido.");
    const client = await this.client();
    const linked = await this.editorSessions.folder(client, value2);
    signal.throwIfAborted();
    if (linked) return openVerifiedProjectFolder(linked, signal);
    const response = await client.request(
      "POST",
      `/api/projects/${value2}/workspace/editor`,
      { machineIdentity: await editorMachineIdentity() },
      AbortSignal.any([signal, AbortSignal.timeout(35e3)])
    );
    const directory = await boundedJson(response);
    if (!response.ok || typeof directory?.path !== "string")
      throw new Error(directory?.error || "La cartella del progetto non \xE8 disponibile da questa finestra. Controlla la connessione Remote SSH.");
    return openVerifiedProjectFolder(directory.path, signal);
  }
  async localProjectFolder(projectId, action, signal) {
    if (!supportsLocalProjectFolders()) throw new Error("Apri YED1Z in una finestra VS Code locale per scegliere una cartella del PC.");
    if (typeof projectId !== "string" || !/^[a-zA-Z0-9_-]{1,200}$/u.test(projectId) || typeof action !== "string" || !["get", "choose", "create", "open"].includes(action)) throw new Error("Progetto o azione non valida.");
    const endpoint2 = this.endpoint(), authKey = keyName(endpoint2), token = await this.context.secrets.get(authKey);
    if (!token) throw new GatewayNotConfigured("Accedi a YED1Z con la tua chiave personale.");
    const response = await new GatewayClient(endpoint2, token).request(
      "GET",
      `/api/projects/${projectId}/local-editor`,
      void 0,
      AbortSignal.any([signal, AbortSignal.timeout(15e3)])
    );
    const access5 = await boundedJson(response);
    if (!response.ok || !access5?.userId) throw new Error(access5?.error || "Progetto non disponibile.");
    const pref = "yed1z.localProjectFolder." + (0, import_node_crypto24.createHash)("sha256").update(JSON.stringify([endpoint2, access5.userId, projectId])).digest("hex");
    const checkSession = async () => {
      if (this.endpoint() !== endpoint2 || await this.context.secrets.get(authKey) !== token || signal.aborted) throw new Error("L\u2019accesso a YED1Z \xE8 cambiato. Ripeti la scelta.");
    };
    await checkSession();
    const saved = this.context.globalState.get(pref, void 0);
    if (action === "get") return saved;
    if (action === "open") {
      if (saved) await openLocalProjectFolder(saved, signal);
      return saved;
    }
    if (access5.canChoose !== true) throw new Error("La scelta di una cartella su questo PC richiede un progetto senza destinazione e il permesso di scrittura.");
    const selected = await chooseLocalProjectFolder(action === "create", void 0, signal);
    if (selected === void 0) return saved;
    await checkSession();
    await this.context.globalState.update(pref, selected);
    return selected;
  }
  async message(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
    const message = raw;
    const lifetime = this.panelLifetime.signal;
    const reply = (value2) => lifetime.aborted ? void 0 : this.post(value2);
    if (message.type === "configure") {
      await this.configure(message.portal === true ? "portal" : "custom");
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
        await reply({ type: "api.result", id: message.id, ok: true, status: 200, data });
      } catch (error) {
        await reply({ type: "api.result", id: message.id, ok: false, status: 400, data: { error: error instanceof Error ? error.message : "Scelta cartella non riuscita." } });
      }
      return;
    }
    if (message.type === "claudeHostStatus" && typeof message.id === "string" && message.id.length <= 120) {
      const data = await claudeHostStatus().catch(() => "unknown");
      await reply({ type: "api.result", id: message.id, ok: true, status: 200, data });
      return;
    }
    if (message.type === "openClaudeSignIn" && typeof message.id === "string" && message.id.length <= 120) {
      try {
        await openClaudeSignIn();
        await reply({ type: "api.result", id: message.id, ok: true, status: 200 });
      } catch (error) {
        await reply({ type: "api.result", id: message.id, ok: false, status: 400, data: { error: error instanceof Error ? error.message : "Apertura del terminale non riuscita." } });
      }
      return;
    }
    if ((message.type === "openClaudeSubscription" || message.type === "openCodexSubscription") && typeof message.id === "string" && message.id.length <= 120) {
      try {
        const claude = message.type === "openClaudeSubscription";
        if (message.remoteControl !== void 0 && (!claude || typeof message.remoteControl !== "boolean"))
          throw new Error("Opzione Controllo remoto non valida.");
        const opened = await openPersonalCli(claude ? "claude" : "codex", message.model, message.remoteControl === true);
        await reply({ type: "api.result", id: message.id, ok: true, status: 200, data: opened });
      } catch (error) {
        await reply({ type: "api.result", id: message.id, ok: false, status: 400, data: {
          error: error instanceof Error ? error.message : "Apertura del terminale non riuscita."
        } });
      }
      return;
    }
    if (["ideSurfaces", "openIdeSurface", "openControlRoom"].includes(String(message.type)) && typeof message.id === "string" && message.id.length <= 120) {
      try {
        const data = message.type === "ideSurfaces" ? await ideSurfaces() : message.type === "openIdeSurface" ? await openIdeSurface(message.surface) : await openControlRoom(this.endpoint(), message.context);
        await reply({ type: "api.result", id: message.id, ok: true, status: 200, data });
      } catch (error) {
        await reply({ type: "api.result", id: message.id, ok: false, status: 400, data: {
          code: error instanceof IdeHandoffError ? error.code : "editor_handoff",
          error: error instanceof IdeHandoffError ? error.message : "Apertura della vista non riuscita."
        } });
      }
      return;
    }
    if (message.type === "openExtensions") {
      await vscode11.commands.executeCommand("workbench.view.extensions");
      return;
    }
    if (message.type === "cancelTerminalHandoff") {
      ++this.terminalRequest;
      return;
    }
    const nativeTerminal = message.type === "openDesktopTerminal" || message.type === "openServerTerminal";
    if ((nativeTerminal || message.type === "desktopPty" || message.type === "desktopFiles" || message.type === "desktopGit" || message.type === "openChatFile") && typeof message.id === "string" && message.id.length <= 120) {
      const view = this.view;
      const request2 = message.type === "openChatFile" ? ++this.chatFileRequest : nativeTerminal ? ++this.terminalRequest : void 0;
      try {
        const client = await this.client();
        if (lifetime.aborted || !view || this.view !== view || !vscode11.workspace.isTrusted) throw new Error("Apri una finestra attendibile di VS Code.");
        let data;
        if (message.type === "openChatFile")
          data = await this.chatFiles.open(
            client,
            this.editorSessions,
            message,
            () => this.view === view && client.endpoint === this.endpoint() && request2 === this.chatFileRequest
          );
        else if (nativeTerminal)
          await this.nativeTerminals.open(
            client,
            this.editorSessions,
            message.type === "openServerTerminal",
            message.target,
            () => this.view === view && client.endpoint === this.endpoint() && request2 === this.terminalRequest
          );
        else if (message.type === "desktopPty") data = await this.terminals.request(client, message.target, message.action, message);
        else {
          const root = await this.editorSessions.authorizeDesktopTarget(client, message.target);
          const target2 = message.target;
          const current = () => !lifetime.aborted && this.view === view && this.editorSessions.desktopTargetCurrent(client.endpoint, target2.userId, target2.choiceId);
          if (message.type === "desktopGit") {
            data = await desktopGit(
              vscode11,
              root,
              message.action,
              message.repositoryId,
              current,
              message.action === "scan" ? message.cursor : message.relativePath
            );
          } else if (message.type === "desktopFiles" && message.action === "upload") {
            data = await desktopUpload(
              root,
              message.relativePath,
              message.name,
              message.content,
              () => current() && client.endpoint === this.endpoint(),
              guardSettings
            );
          } else if (message.action === "image" || message.action === "preview" || message.action === "text") {
            data = message.action === "text" ? await desktopText(root, message.relativePath) : message.action === "image" ? await desktopImage(root, message.relativePath) : await desktopPreview(root, message.relativePath, message.sha256);
            if (!current()) throw new Error("La cartella \xE8 cambiata. Aggiorna la vista.");
          } else {
            data = await desktopFiles(root, message.action, message.relativePath, message.cursor);
            if (data && !current()) throw new Error("La cartella \xE8 cambiata. Aggiorna la vista.");
          }
        }
        if (this.view === view) await reply({ type: "api.result", id: message.id, ok: true, status: 200, data });
      } catch (error) {
        if (message.type === "openChatFile") {
          if (this.view === view) await reply({
            type: "api.result",
            id: message.id,
            ok: false,
            status: 400,
            data: chatFileFailure(error)
          });
          return;
        }
        const upload = message.type === "desktopFiles" && message.action === "upload" && error instanceof AppError ? error : void 0;
        if (this.view === view) await reply({
          type: "api.result",
          id: message.id,
          ok: false,
          status: upload?.status ?? 400,
          data: { code: upload?.code ?? "desktop_workspace", error: error instanceof Error ? error.message : "Operazione locale non riuscita." }
        });
      }
      return;
    }
    if ((message.type === "editorFolder" || message.type === "importSshConfig" || message.type === "chooseEditorFolder" || message.type === "chooseDesktopWorkspace" || message.type === "openDesktopRoot" || message.type === "openProjectFolder" || message.type === "localProjectFolder") && typeof message.id === "string" && message.id.length <= 120) {
      const opening = message.type === "openDesktopRoot" || message.type === "openProjectFolder" || message.type === "chooseEditorFolder" || message.type === "localProjectFolder" && message.action === "open";
      const signal = opening ? this.nextFolderOpen() : lifetime;
      try {
        const data = message.type === "localProjectFolder" ? await this.localProjectFolder(message.projectId, message.action, signal) : message.type === "chooseDesktopWorkspace" ? await this.editorSessions.chooseDesktopWorkspace(await this.client(), message.action) : message.type === "openDesktopRoot" ? await this.openDesktopRoot(message.path, signal) : message.type === "openProjectFolder" ? await this.openProjectFolder(message.projectId, signal) : message.type === "chooseEditorFolder" ? await chooseEditorFolder(signal) : message.type === "editorFolder" ? await editorFolder(message.interactive !== false) : await importSshConfig();
        await reply({ type: "api.result", id: message.id, ok: true, status: 200, data });
      } catch (error) {
        if (opening && signal.aborted) {
          await reply({ type: "api.result", id: message.id, ok: true, status: 200, data: message.type === "localProjectFolder" ? void 0 : "cancelled" });
          return;
        }
        await reply({ type: "api.result", id: message.id, ok: false, status: 400, data: { code: "editor_observation", error: error instanceof Error ? error.message : "Osservazione dell\u2019editor non riuscita." } });
      }
      return;
    }
    if (message.type === "open-portal") {
      await this.openPortal();
      return;
    }
    if (message.type === "openCockpit") {
      const path34 = message.path === "/" ? "/" : "/cockpit";
      await vscode11.env.openExternal(vscode11.Uri.parse(gatewayUrl(this.endpoint()) + path34));
      return;
    }
    if (message.type === "copyText") {
      const id2 = typeof message.id === "string" && message.id.length <= 120 ? message.id : void 0;
      try {
        if (typeof message.text !== "string" || Buffer.byteLength(message.text) > 16e6) throw new Error("Invalid clipboard payload");
        await vscode11.env.clipboard.writeText(message.text);
        if (id2) await reply({ type: "api.result", id: id2, ok: true, status: 200 });
      } catch {
        if (id2) await reply({ type: "api.result", id: id2, ok: false, status: 400, data: { code: "clipboard", error: "Copia negli appunti non riuscita." } });
      }
      return;
    }
    if (message.type === "openDiff" && typeof message.text === "string" && Buffer.byteLength(message.text) <= 2e6) {
      const document2 = await vscode11.workspace.openTextDocument({ language: "diff", content: message.text });
      if (!lifetime.aborted) await vscode11.window.showTextDocument(document2, { preview: true });
      return;
    }
    if (message.type === "attachSelection") {
      if (typeof message.requestId === "string") await this.addSelection(message.requestId);
      return;
    }
    if (message.type === "notifyApproval") {
      void vscode11.window.showInformationMessage(message.english === true ? "YED1Z \xB7 Approval required." : "YED1Z \xB7 Serve la tua approvazione.");
      return;
    }
    if (message.type === "saveFile") {
      const cancel = () => {
        void this.post({ type: "savedFile", ok: false, error: "La sessione \xE8 cambiata. Verifica il file prima di riprovare." });
      };
      lifetime.addEventListener("abort", cancel, { once: true });
      try {
        if (typeof message.name !== "string" || typeof message.content !== "string" || Buffer.byteLength(message.content) > 16e6) throw new Error("File da esportare non valido o troppo grande.");
        const name = import_node_path36.default.basename(message.name.replace(/\\/g, "/")).replace(/[\x00-\x1f\x7f]/g, "").slice(0, 180);
        if (!name || name === "." || name === "..") throw new Error("Nome del file non valido.");
        const image = typeof message.mime === "string" && message.mime.startsWith("image/") ? message.mime : void 0;
        if (image && (binaryAttachmentMime(name) !== image || !rasterBytes(message.content, image)))
          throw new Error("Immagine non valida per questo formato.");
        const destination = await vscode11.window.showSaveDialog({ title: "Salva esportazione YED1Z", defaultUri: vscode11.Uri.joinPath(currentEditorFolder()?.uri ?? vscode11.Uri.file((0, import_node_os18.homedir)()), downloadFilename(name)) });
        if (lifetime.aborted) return;
        if (!destination) {
          await reply({ type: "savedFile", ok: false, error: "Esportazione annullata." });
          return;
        }
        await vscode11.workspace.fs.writeFile(destination, Buffer.from(message.content, image ? "base64" : "utf8"));
        await reply({ type: "savedFile", ok: true });
      } catch (error) {
        await reply({ type: "savedFile", ok: false, error: error instanceof Error ? error.message : "Esportazione non riuscita." });
      } finally {
        lifetime.removeEventListener("abort", cancel);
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
        if (url.protocol === "https:" && !url.port && !url.username && !url.password && ["auth.openai.com", "auth0.openai.com", "chatgpt.com", "accounts.google.com"].includes(url.hostname)) await vscode11.env.openExternal(vscode11.Uri.parse(url.href));
      } catch {
      }
      return;
    }
    if (message.type !== "api" && message.type !== "downloadFile" && message.type !== "saveMedia" || typeof message.id !== "string" || message.id.length > 120 || this.requests.has(message.id)) return;
    const id = message.id, controller = new AbortController(), timer = setTimeout(() => controller.abort(), gatewayTimeoutMs(message.method, message.path));
    this.requests.set(id, controller);
    let finishAutomatic;
    try {
      if (this.requests.size > 16) throw new Error("Troppe richieste contemporanee.");
      const endpointPath = apiPath(message.path);
      if (message.type === "saveMedia") {
        const data2 = await saveMedia(await this.client(), endpointPath, controller.signal);
        controller.signal.throwIfAborted();
        await this.post({ type: "api.result", id, ok: true, status: 200, data: data2 });
        return;
      }
      if (message.type === "downloadFile") {
        if (!isDeliveryDownload(endpointPath) || typeof message.name !== "string") throw new Error("Percorso di download non valido.");
        const name = downloadFilename(message.name);
        const response2 = await (await this.client()).request("GET", endpointPath, void 0, controller.signal);
        if (!response2.ok) {
          const error = await boundedJson(response2).catch(() => ({}));
          controller.signal.throwIfAborted();
          await this.post({ type: "api.result", id, ok: false, status: response2.status, data: { error: error?.error ?? "Download non riuscito." } });
          return;
        }
        const bytes = await downloadBytes(response2);
        const destination = await vscode11.window.showSaveDialog({ title: "Salva consegna YED1Z", defaultUri: vscode11.Uri.joinPath(currentEditorFolder()?.uri ?? vscode11.Uri.file((0, import_node_os18.homedir)()), name) });
        controller.signal.throwIfAborted();
        if (destination) await vscode11.workspace.fs.writeFile(destination, bytes);
        controller.signal.throwIfAborted();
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
      const personalPreference = method === "PATCH" && ["/api/me/appearance", "/api/me/intelligence", "/api/me/position"].includes(endpointPath) || method === "POST" && (endpointPath === "/api/me/views" || /^\/api\/me\/deliveries\/[a-zA-Z0-9_-]+\/read$/.test(endpointPath)) || method === "DELETE" && /^\/api\/me\/views\/view_[a-f0-9]{32}$/.test(endpointPath);
      if (method !== "GET" && !vscode11.workspace.isTrusted && !personalPreference) throw new Error("Rendi attendibile il workspace prima di inviare attivit\xE0 o file al gateway.");
      let body = message.body;
      let editorSelection;
      const client = await this.client();
      const creatingServerChat = method === "POST" && /^\/api\/workbench\/servers\/[^/]+\/conversations$/.test(endpointPath);
      const changingServerFolder = method === "PATCH" && /^\/api\/conversations\/[a-zA-Z0-9_-]+\/workspace-scope$/.test(endpointPath);
      if ((creatingServerChat || changingServerFolder) && body && typeof body === "object" && "editor" in body) {
        const request2 = body;
        const expected = creatingServerChat ? request2.serverPath : request2.path;
        if (vscode11.env.remoteName !== "ssh-remote" || !runsOnEditorHost() || typeof expected !== "string" || currentEditorFolder()?.uri.fsPath !== expected)
          throw new Error("Verifica la cartella aperta in VS Code e riprova.");
        const folder = await observeRegisteredDirectory(expected);
        const machineIdentity = await editorMachineIdentity();
        if (folder.path !== expected || !vscode11.workspace.isTrusted || currentEditorFolder()?.uri.fsPath !== expected)
          throw new Error("La cartella di VS Code \xE8 cambiata. Verifica la destinazione e riprova.");
        body = { ...request2, editor: { ...folder, machineIdentity } };
      }
      if (method === "POST" && endpointPath === "/api/git-profiles/identity") {
        body = await editorGitHubIdentity(body, client.endpoint, this.context.globalState, controller.signal);
        controller.signal.throwIfAborted();
        if (!body) {
          await this.post({ type: "api.result", id, ok: true, status: 200, data: { skipped: true } });
          return;
        }
      }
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
        const chat = /^\/api\/conversations\/([a-zA-Z0-9_-]+)\/(?:messages|rewrite)$/.exec(endpointPath);
        const resume = /^\/api\/runs\/[a-zA-Z0-9_-]+\/resume$/.test(endpointPath);
        if ((chat || resume) && ("editorScope" in input || "editorAutomatic" in input || "automaticTurn" in input)) {
          const { editorProjectId, editorRootHint, editorAutomatic, automaticTurn: _turn, editorScope: _scope, ...message2 } = input;
          if (editorRootHint !== void 0 && (typeof editorRootHint !== "string" || editorRootHint !== currentEditorFolder()?.uri.fsPath))
            throw new Error("La cartella aperta in VS Code \xE8 cambiata. Controlla la destinazione prima di inviare di nuovo.");
          if (editorAutomatic !== void 0) {
            if (!("editorScope" in input) || typeof editorProjectId !== "string" || !/^[a-zA-Z0-9_-]{1,200}$/u.test(editorProjectId) || message2.permissions?.commands !== true)
              throw new Error("I comandi automatici richiedono un progetto collegato e l\u2019autorizzazione per questo turno.");
            const conversationId = chat?.[1] ?? message2.editorConversationId;
            if (typeof conversationId !== "string" || !/^[a-zA-Z0-9_-]{1,200}$/u.test(conversationId))
              throw new Error("Riapri la conversazione da riprendere.");
            const automatic = await this.editorSessions.prepareAutomatic(client, editorProjectId, conversationId, editorAutomatic);
            finishAutomatic = automatic.finish;
            body = { ...message2, editorScope: automatic.proof };
          } else if ("editorScope" in input) {
            const execution = typeof editorProjectId === "string" ? await this.editorSessions.connect(client, editorProjectId) : await editorFolder(false).catch(() => void 0) ?? null;
            body = { ...message2, editorScope: execution };
          } else body = message2;
        }
      }
      if ((method === "POST" && ["/api/accounts", "/api/connections"].includes(endpointPath) || method === "PATCH" && /^\/api\/accounts\/[a-zA-Z0-9_-]+$/.test(endpointPath)) && body && typeof body === "object" && !Array.isArray(body)) {
        const account = { ...body };
        if (account.requestSecret === true) {
          const secret = await vscode11.window.showInputBox({ title: "YED1Z \xB7 Chiave del provider", prompt: "La chiave viene inviata al gateway e non entra nel webview.", password: true, ignoreFocusOut: true });
          if (!secret) throw new Error("Inserimento della chiave annullato.");
          account.secret = secret;
        }
        delete account.requestSecret;
        body = account;
      }
      if ((method === "POST" && endpointPath === "/api/git-profiles" || method === "PATCH" && /^\/api\/git-profiles\/[a-zA-Z0-9_-]+$/.test(endpointPath)) && body && typeof body === "object" && !Array.isArray(body)) {
        const profile = { ...body };
        if (profile.requestSecret === true) {
          const token = await vscode11.window.showInputBox({ title: "YED1Z \xB7 Token Git", prompt: "La credenziale viene inviata al gateway configurato e non entra nel webview.", password: true, ignoreFocusOut: true, validateInput: (value2) => value2.length > 16e3 ? "Token troppo lungo." : !value2.trim() ? "Inserisci il token o annulla." : null });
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
          const code = await vscode11.window.showInputBox({ title: "YED1Z \xB7 Risposta di autorizzazione", prompt: "Incolla il codice o URL restituito dal provider dopo il login.", password: true, ignoreFocusOut: true, validateInput: (value2) => value2.trim().length > 4096 ? "Risposta troppo lunga." : null });
          if (!code?.trim()) throw new Error("Inserimento del codice annullato.");
          response2.code = code.trim();
        }
        delete response2.requestCode;
        body = response2;
      }
      const response = await client.request(method, endpointPath, body, controller.signal).catch((error) => {
        if (controller.signal.aborted || endpointPath.split("?")[0] !== "/api/bootstrap") throw error;
        throw new Error(connectionProblem(client.endpoint));
      });
      let data;
      try {
        data = await boundedJson(response);
        if (!response.body) throw new Error("Risposta senza contenuto.");
      } catch {
        controller.signal.throwIfAborted();
        if (response.status === 401) this.terminals.dispose();
        await this.post({ type: "api.result", id, ok: false, status: response.status, data: {
          error: response.ok ? "Risposta del gateway incompleta. Controlla lo stato prima di ripetere l\u2019operazione." : `Il gateway ha risposto HTTP ${response.status}.`,
          code: "invalid_response"
        } });
        return;
      }
      controller.signal.throwIfAborted();
      finishAutomatic?.(response.ok ? data : void 0);
      finishAutomatic = void 0;
      if (method === "GET" && endpointPath.split("?")[0] === "/api/bootstrap" && response.ok && !controller.signal.aborted) {
        const bootstrap = data;
        this.terminals.reconcile(client.endpoint, bootstrap.user, bootstrap);
        if (bootstrap.user && Array.isArray(bootstrap.projects)) this.editorSessions.reconnectDesktop(client, bootstrap.projects, bootstrap.user.id);
        if (Array.isArray(bootstrap.runs)) for (const run2 of bootstrap.runs) this.editorSessions.observeRun(run2.projectId, run2.id, run2.status);
      }
      if (response.status === 401) this.terminals.dispose();
      if (editorSelection) {
        if (response.ok) await this.editorSessions.remember(client, data, editorSelection, response.status === 201, response.headers.get("X-Yed1z-Editor-Key-Digest"));
        else if (response.status < 500) await this.editorSessions.discardDesktop(client, editorSelection.mount);
      }
      controller.signal.throwIfAborted();
      await this.post({ type: "api.result", id, ok: response.ok, status: response.status, data });
    } catch (error) {
      if (this.requests.get(id) !== controller) return;
      const status = controller.signal.aborted ? 499 : error instanceof GatewayNotConfigured ? 401 : 502;
      await this.post({ type: "api.result", id, ok: false, status, data: { error: controller.signal.aborted ? "Richiesta interrotta." : error instanceof Error ? error.message : "Gateway non raggiungibile.", code: "host_error" } });
    } finally {
      finishAutomatic?.();
      clearTimeout(timer);
      if (this.requests.get(id) === controller) this.requests.delete(id);
    }
  }
  async subscribe(after) {
    this.stream?.abort();
    const controller = new AbortController();
    this.stream = controller;
    let cursor = Number.isSafeInteger(after) && after >= 0 ? after : 0;
    while (!controller.signal.aborted && this.view) {
      const idle = new AbortController();
      const signal = AbortSignal.any([controller.signal, idle.signal]);
      const watchdog = setTimeout(() => idle.abort(), 5e4);
      try {
        const response = await (await this.client()).request("GET", `/api/events?after=${cursor}`, void 0, signal);
        if (!response.ok || !response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
          await response.body?.cancel().catch(() => {
          });
          throw new Error(`Streaming HTTP ${response.status}.`);
        }
        signal.throwIfAborted();
        await this.post({ type: "connection", connected: true });
        await consumeEvents(response, (event) => {
          if (typeof event.type !== "string" || typeof event.id !== "number" || !Number.isSafeInteger(event.id) || event.id !== 0 && event.id <= cursor) return;
          if (event.id > 0) cursor = event.id;
          if (event.type === "run.updated") this.editorSessions.observeRun(event.projectId, event.runId, event.data?.status);
          void this.post({ type: "event", event });
        }, signal, () => watchdog.refresh());
        if (!controller.signal.aborted) await this.post({ type: "connection", connected: false });
      } catch (error) {
        if (!controller.signal.aborted) await this.post({ type: "connection", connected: false, message: error instanceof Error ? error.message : "Connessione interrotta." });
      } finally {
        clearTimeout(watchdog);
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
  async configure(mode = "portal") {
    if (this.configurePromise) return this.configurePromise;
    this.configurePromise = this.doConfigure(mode);
    try {
      await this.configurePromise;
    } catch (error) {
      void vscode11.window.showErrorMessage(error instanceof Error ? error.message : "Collegamento a YED1Z non riuscito.");
    } finally {
      this.configurePromise = void 0;
    }
  }
  async customEndpoint(saved) {
    if (saved.length) {
      const choices = saved.map((endpoint2) => ({ label: endpoint2, description: endpoint2 === this.endpoint() ? "Gateway in uso" : "Gateway salvato", endpoint: endpoint2 }));
      const pick = await vscode11.window.showQuickPick([...choices, { label: "Aggiungi un gateway", description: "", endpoint: "" }], { title: "YED1Z \xB7 Gateway dell\u2019editor" });
      if (!pick) return;
      if (pick.endpoint) return gatewayUrl(pick.endpoint);
    }
    const value2 = await vscode11.window.showInputBox({
      title: "YED1Z \xB7 Collega Control Room",
      value: this.endpoint(),
      ignoreFocusOut: true,
      prompt: "Indirizzo del gateway personalizzato. In Remote SSH, localhost indica la macchina remota.",
      validateInput: (value3) => {
        try {
          gatewayUrl(value3);
          return null;
        } catch (error) {
          return error.message;
        }
      }
    });
    return value2 ? gatewayUrl(value2) : void 0;
  }
  async doConfigure(mode) {
    const saved = this.context.globalState.get("yed1z.endpoints", []);
    const endpoint2 = mode === "portal" ? portal : await this.customEndpoint(saved);
    if (!endpoint2) return;
    const key2 = keyName(endpoint2);
    const previous = await this.context.secrets.get(key2);
    const verify2 = async (token2) => {
      const client = new GatewayClient(endpoint2, token2);
      return client.verifyKey().catch((error) => {
        if (error instanceof TypeError || error instanceof Error && error.name === "TimeoutError") throw new Error(connectionProblem(endpoint2));
        throw error;
      });
    };
    let token = previous;
    if (mode === "custom" || !token || !await verify2(token)) {
      const keep = mode === "custom" ? previous : void 0;
      const entered = await vscode11.window.showInputBox({
        title: "YED1Z \xB7 Chiave personale",
        password: true,
        ignoreFocusOut: true,
        prompt: keep ? endpoint2 + " \xB7 Lascia vuoto per conservare la chiave salvata." : endpoint2 + " \xB7 Inserisci la chiave personale che usi sul portale. VS Code la ricorder\xE0.",
        validateInput: (value2) => value2.trim() || keep ? null : "Inserisci la chiave personale."
      });
      if (entered === void 0) return;
      token = entered.trim() || keep;
      if (!token) return;
      if (!await verify2(token)) throw new Error("Chiave non valida per " + endpoint2 + ". Verifica la chiave personale e riprova.");
    }
    if (token !== previous) await this.context.secrets.store(key2, token);
    await this.context.globalState.update("yed1z.endpoint", endpoint2);
    this.editorSessions.dispose();
    this.abortAll();
    await this.context.globalState.update("yed1z.endpoints", [endpoint2, ...saved.filter((item) => item !== endpoint2)].slice(0, 25));
    await this.postHost();
    await this.post({ type: "configured" });
    if (!this.view) await vscode11.commands.executeCommand("haloforge.chat.focus");
  }
  async uploadFile(uri) {
    try {
      await openUploadPanel(uri, () => this.client());
    } catch (error) {
      void vscode11.window.showErrorMessage(error instanceof Error ? error.message : "Caricamento non disponibile.");
    }
  }
  async addSelection(requestId) {
    const lifetime = this.panelLifetime.signal;
    const missing = async () => {
      if (requestId !== void 0) await this.post({ type: "selection", requestId, name: "", content: "" });
    };
    if (!vscode11.workspace.isTrusted) {
      void vscode11.window.showErrorMessage("Rendi attendibile il workspace prima di trasferire una selezione.");
      return missing();
    }
    const editor = vscode11.window.activeTextEditor;
    if (!editor || editor.selection.isEmpty) return missing();
    const content = editor.document.getText(editor.selection);
    if (Buffer.byteLength(content) > 1e6) {
      void vscode11.window.showErrorMessage("La selezione supera 1 MB.");
      return missing();
    }
    await vscode11.commands.executeCommand("haloforge.chat.focus");
    if (lifetime.aborted) return;
    if (!vscode11.workspace.isTrusted) return missing();
    await this.post({
      type: "selection",
      name: vscode11.workspace.asRelativePath(editor.document.uri),
      content,
      ...requestId !== void 0 && { requestId }
    });
  }
  async openPortal() {
    await vscode11.env.openExternal(vscode11.Uri.parse(gatewayUrl(this.endpoint()) + "/control"));
  }
  dispose() {
    this.hostSubscription.dispose();
    this.chatFiles.dispose();
    this.editorSessions.dispose();
    this.abortAll();
  }
};
function activate(context) {
  const view = new CommandView(context);
  context.subscriptions.push(
    view,
    vscode11.window.registerWebviewViewProvider("haloforge.chat", view, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode11.commands.registerCommand("haloforge.open", () => vscode11.commands.executeCommand("haloforge.chat.focus")),
    vscode11.commands.registerCommand("yed1z.uploadFile", (uri) => view.uploadFile(uri)),
    vscode11.commands.registerCommand("yed1z.configure", () => view.configure()),
    vscode11.commands.registerCommand("yed1z.customGateway", () => view.configure("custom")),
    vscode11.commands.registerCommand("haloforge.addSelection", () => view.addSelection()),
    vscode11.commands.registerCommand("yed1z.openPortal", () => view.openPortal())
  );
  registerUpdates(vscode11, context);
}
function deactivate() {
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  CommandView,
  activate,
  deactivate
});
