import type { HardwareMeasurements, Telemetry } from './contracts.ts';
import type { NetworkInterfaceTelemetry } from './adapters/local-telemetry.ts';
import type { NodeTelemetry } from './adapters/telemetry.ts';

/** Update only metrics with timestamped sensor values. A partial or failed
 * probe cannot change the value or observation time of an earlier reading. */
export function combineObservation(previous: Telemetry | undefined, data: NodeTelemetry, probeMs: number): Telemetry {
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
