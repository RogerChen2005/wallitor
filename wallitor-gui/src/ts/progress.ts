export function completion(received: number, total: number | null) {
  if (!total || total <= 0 || !Number.isFinite(total) || !Number.isFinite(received))
    return undefined
  return Math.min(100, Math.floor((Math.max(0, received) / total) * 100))
}
export function sizeLabel(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KiB'
  return (bytes / 1048576).toFixed(2) + ' MiB'
}
