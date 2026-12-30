import type { HardwareMeasurements, NodeConfig, Telemetry } from './contracts.ts';
import type { NetworkInterfaceTelemetry } from './adapters/local-telemetry.ts';
import type { NodeTelemetry } from './adapters/telemetry.ts';

// The installed strix-probe.py rounds its two hwmon inputs to one decimal
// with Python round(x, 1). For nonnegative binary64 inputs the only exact
// decimal ties rounded differently by toFixed(1) have fractional part .25.
function probePrecision(value: number): number {
  return value % 1 === 0.25 ? Math.floor(value) + 0.2 : Number(value.toFixed(1));
}

/** Update only metrics with timestamped sensor values. A partial or failed
 * probe cannot change the value or observation time of an earlier reading. */
export function combineObservation(previous: Telemetry | undefined, data: NodeTelemetry, probeMs: number, kind: NodeConfig['kind']): Telemetry {
  const current: Telemetry = {
    ...previous, nodeId: data.nodeId, status: data.status, lastAttemptAt: data.lastAttemptAt,
    quality: previous?.quality ?? (data.quality === 'legacy-unverified' ? data.quality : 'unknown')
  };
  const time = data.observedAt;
  if (!time || data.quality !== 'measured' || (current.observedAt && current.observedAt > time)) return current;
  current.quality = data.quality;
  current.observedAt = time;
  delete current.error;
  const gpu = data.gpus[0];
  const measurements: HardwareMeasurements = {
    cpuPercent: data.cpu.utilization, cpuTempC: data.cpu.temperatureC,
    ramUsedBytes: data.memory.usedBytes, ramTotalBytes: data.memory.totalBytes,
    gpuPercent: gpu?.utilization, gpuTempC: gpu?.temperatureC, gpuPowerW: gpu?.powerWatts,
    gpuMemoryUsedBytes: gpu?.memoryUsedBytes, gpuMemoryTotalBytes: gpu?.memoryTotalBytes,
    gpuClockMHz: gpu?.clockMHz, gpuFanPercent: gpu?.fanPercent, fanRpm: data.cooling?.fanRpm,
    diskUsedBytes: data.disk?.usedBytes, diskTotalBytes: data.disk?.totalBytes, nvmeTempC: data.disk?.nvmeCompositeC
  };
  current.metricObservedAt = { ...previous?.metricObservedAt };
  for (const key of Object.keys(measurements) as (keyof HardwareMeasurements)[]) {
    const value = measurements[key];
    if (value === undefined) continue;
    current[key] = value;
    current.metricObservedAt[key] = time;
  }
  // This curve belongs to the two COMPUTE chassis. Only pair inputs from
  // this individual measured sample, never a new temperature with old power.
  if (kind === 'strix' && ['strix01', 'strix02'].includes(data.nodeId) && gpu?.vendor === 'amd'
      && data.cooling?.fanRpm === undefined && data.cpu.temperatureC !== undefined && gpu.powerWatts !== undefined) {
    const cpuTempC = probePrecision(data.cpu.temperatureC), apuPowerW = probePrecision(gpu.powerWatts);
    const rpm = 1800 + Math.max(0, cpuTempC - 40) * 55 + Math.max(0, apuPowerW - 10) * 20;
    current.fanEstimate = { source: 'strix-probe-thermal-curve', observedAt: time,
      rpm: Math.trunc(Math.min(4800, Math.max(1750, rpm))), cpuTempC, apuPowerW };
  } else if (data.cooling?.fanRpm !== undefined || kind !== 'strix') {
    delete current.fanEstimate;
  }
  const previousNetwork = (previous?.details?.network ?? []) as NetworkInterfaceTelemetry[];
  const elapsed = previous?.observedAt ? (Date.parse(time) - Date.parse(previous.observedAt)) / 1000 : 0;
  const network = data.network?.map(n => {
    const before = previousNetwork.find(old => old.name === n.name);
    const rate = (key: 'rxBytes' | 'txBytes') => {
      const current = n[key], old = before?.[key];
      if (elapsed > 0 && current !== undefined && old !== undefined && current >= old) return (current - old) / elapsed;
    };
    return { ...n, rxBytesPerSecond: rate('rxBytes'), txBytesPerSecond: rate('txBytes') };
  });
  current.details = { gpus: data.gpus, disk: data.disk, network, probeMs, errors: data.errors };
  return current;
}
