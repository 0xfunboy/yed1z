/** Normal-zone headroom above the kernel minimum, excluding CMA. Only count
 * memory released by an outgoing Gufo for the initial projection. The EVO
 * controller rechecks both cold ranks before allocating anything. */
export function needsStrixReclaim(resident: string, normalReserveKiB: number, gpuActiveKiB: number): boolean {
    if (resident === 'strix-nixlab1214') return false;
    return normalReserveKiB + (resident === 'strix-qwen' ? gpuActiveKiB : 0) < 112 * 1024 ** 2;
}
