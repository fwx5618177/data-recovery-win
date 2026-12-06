import { formatSize } from './formatters'

export interface BackendDrive {
  path: string
  name?: string
  size?: number
  sizeHuman?: string
  driveType?: string // 'physical' | 'logical' | 'dev-placeholder'
  fileSystem?: string
  isRemovable?: boolean
}

export interface BackendSmartHealth {
  available: boolean
  healthy: boolean
  model?: string
  serial?: string
  powerOnHours?: number
  reallocated?: number
  pendingSectors?: number
  uncorrectableErrors?: number
  temperature?: number
  notes?: string
  source?: string
}

export interface SmartMetricRow {
  id: string
  name: string
  value: string
  status: 'ok' | 'warning' | 'critical'
}

export interface SmartReportModel {
  available: boolean
  isNVMeBlocked: boolean
  healthLabel: '良好' | '警告' | '危险' | '不可用'
  healthSeverity: 'ok' | 'warning' | 'critical' | 'unavailable'
  model: string
  serial: string
  temperatureText: string
  powerOnText: string
  source: string
  notes: string
  metrics: SmartMetricRow[]
}

export interface PartitionedDrives {
  logical: BackendDrive[]
  physical: BackendDrive[]
  placeholders: BackendDrive[]
}

/**
 * 将后端 GetDrives() 返回的扁平列表拆分为逻辑分区、物理盘、开发占位卡。
 * 当系统只返回物理盘（如 macOS / Linux）或只返回逻辑盘时，供界面智能选择默认视图。
 */
export function partitionDrives(drives: BackendDrive[]): PartitionedDrives {
  const logical: BackendDrive[] = []
  const physical: BackendDrive[] = []
  const placeholders: BackendDrive[] = []

  for (const d of drives) {
    if (!d) continue
    if (d.driveType === 'dev-placeholder') {
      placeholders.push(d)
    } else if (d.driveType === 'physical') {
      physical.push(d)
    } else {
      logical.push(d)
    }
  }
  return { logical, physical, placeholders }
}

/**
 * 提取磁盘卡片的主徽标文字（如 Windows "C:/"、macOS "disk2"、Linux "sda1"）
 */
export function extractDriveShortCode(drive: BackendDrive): string {
  const path = String(drive.path || '').trim()
  const winLetter = path.match(/([A-Za-z]):[\\/]?$/)
  if (winLetter) return `${winLetter[1].toUpperCase()}:/`
  const physWin = path.match(/PhysicalDrive(\d+)/i)
  if (physWin) return `磁盘 ${physWin[1]}`
  const unixDev = path.match(/\/dev\/(r?disk\d+(?:s\d+)?|[a-z]+\d*(?:n\d+p?\d*)?)$/i)
  if (unixDev) return unixDev[1]
  return drive.name?.trim() || path || '未知磁盘'
}

/**
 * 格式化磁盘容量文本：优先使用后端 sizeHuman，否则用 formatSize 计算。
 */
export function formatDriveCapacity(drive: BackendDrive): string {
  const human = drive.sizeHuman?.trim()
  if (human && human !== '0 B' && human !== '0B') return human
  if (typeof drive.size === 'number' && drive.size > 0) return formatSize(drive.size)
  return '需授权读取'
}

/**
 * 将后端 QueryDiskHealth 返回的 SmartHealth 转换为 SmartModal 展示模型。
 */
export function adaptSmartHealth(
  raw: BackendSmartHealth | null | undefined,
  fallbackName: string,
): SmartReportModel {
  if (!raw || !raw.available) {
    const source = raw?.source || 'unavailable'
    const isNVMeBlocked = source.includes('nvme') && source.includes('blocked')
    return {
      available: false,
      isNVMeBlocked,
      healthLabel: '不可用',
      healthSeverity: 'unavailable',
      model: raw?.model || fallbackName,
      serial: raw?.serial || '--',
      temperatureText: '--',
      powerOnText: '--',
      source,
      notes: raw?.notes || '当前设备未返回 S.M.A.R.T. 健康数据。',
      metrics: [],
    }
  }

  const reallocated = Number(raw.reallocated || 0)
  const pending = Number(raw.pendingSectors || 0)
  const uncorrectable = Number(raw.uncorrectableErrors || 0)
  const temp = Number(raw.temperature || 0)
  const hours = Number(raw.powerOnHours || 0)

  const hasCritical = !raw.healthy || uncorrectable > 0 || reallocated > 50 || pending > 10
  const hasWarning = !hasCritical && (reallocated > 0 || pending > 0 || temp > 55)

  const healthSeverity: SmartReportModel['healthSeverity'] = hasCritical
    ? 'critical'
    : hasWarning
      ? 'warning'
      : 'ok'
  const healthLabel: SmartReportModel['healthLabel'] = hasCritical
    ? '危险'
    : hasWarning
      ? '警告'
      : '良好'

  const metrics: SmartMetricRow[] = [
    {
      id: '0x05',
      name: '重映射扇区计数 (Reallocated Sectors)',
      value: String(reallocated),
      status: reallocated > 50 ? 'critical' : reallocated > 0 ? 'warning' : 'ok',
    },
    {
      id: '0xC5',
      name: '待映射摇摆扇区 (Current Pending Sectors)',
      value: String(pending),
      status: pending > 10 ? 'critical' : pending > 0 ? 'warning' : 'ok',
    },
    {
      id: '0xC6',
      name: '不可纠正错误 (Uncorrectable Errors)',
      value: String(uncorrectable),
      status: uncorrectable > 0 ? 'critical' : 'ok',
    },
    {
      id: '0xC2',
      name: '设备温度 (Temperature)',
      value: temp > 0 ? `${temp} °C` : '--',
      status: temp > 65 ? 'critical' : temp > 55 ? 'warning' : 'ok',
    },
    {
      id: '0x09',
      name: '累计通电时间 (Power-On Hours)',
      value:
        hours > 0
          ? `${hours.toLocaleString()} 小时 (约 ${(hours / 24 / 365).toFixed(1)} 年)`
          : '--',
      status: 'ok',
    },
  ]

  return {
    available: true,
    isNVMeBlocked: false,
    healthLabel,
    healthSeverity,
    model: raw.model || fallbackName,
    serial: raw.serial || '--',
    temperatureText: temp > 0 ? `${temp}°C` : '--',
    powerOnText: hours > 0 ? `${hours.toLocaleString()} 小时` : '--',
    source: raw.source || 'native',
    notes: raw.notes || '',
    metrics,
  }
}
