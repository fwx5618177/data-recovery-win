export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B'
  }

  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let size = bytes
  let unitIndex = 0

  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024
    unitIndex += 1
  }

  return `${size.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`
}

export function formatDuration(value: number | string | null | undefined): string {
  if (value == null || value === '') {
    return '--'
  }

  if (typeof value === 'string') {
    return value
  }

  if (!Number.isFinite(value) || value < 0) {
    return '--'
  }

  if (value < 60) {
    return `${value.toFixed(1)} 秒`
  }

  if (value < 3600) {
    const minutes = Math.floor(value / 60)
    const seconds = Math.round(value % 60)
    return `${minutes} 分 ${seconds} 秒`
  }

  const hours = Math.floor(value / 3600)
  const minutes = Math.round((value % 3600) / 60)
  return `${hours} 小时 ${minutes} 分`
}

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }

  return Math.max(0, Math.min(value, 100))
}

export function formatConfidence(value: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }

  const percent = value > 1 ? value : value * 100
  return Math.round(clampPercent(percent))
}

export function formatSpeed(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) {
    return '0 B/s'
  }

  return `${formatSize(bytesPerSecond)}/s`
}

export function formatPath(
  file:
    | {
        originalPath?: string
        path?: string
        source?: string
        description?: string
        validationMsg?: string
      }
    | null
    | undefined,
): string {
  if (file?.originalPath) {
    return file.originalPath
  }
  if (file?.path) {
    return file.path
  }
  // 对于深度扫描来源的文件，优先使用文件类型描述
  if (file?.source === 'carver' && file?.description) {
    return file.description
  }
  if (file?.source === 'carver' && file?.validationMsg) {
    return file.validationMsg
  }
  return '原始路径不可用'
}
