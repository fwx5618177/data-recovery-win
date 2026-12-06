import { toast } from './toast'
import type { ToolDialogProps } from './components/ToolDialog'
import type { DirectActionId } from './catalog'

export type ToolDialogConfig = Omit<ToolDialogProps, 'onClose' | 'wailsApp'>

export interface ToolActionContext {
  wailsApp: any
  outputDir: string
  drivePath: string
  onOpenImage: () => void
  onScanImagePath?: (imagePath: string) => void
  onDuplicateGroups: (groups: string[][]) => void
  onToolDialog: (dlg: ToolDialogConfig) => void
  onShowOnboarding: () => void
}

function getErrText(err: unknown): string {
  if (err instanceof Error) return err.message.trim()
  return String((err as any)?.message || err || '未知错误').trim()
}

async function runSafeAsync<T>(
  fn: () => Promise<T>,
  formatMsg: (normalized: T | []) => string,
): Promise<void> {
  try {
    const res = await fn()
    const normalized = res == null ? ([] as unknown as T) : res
    const msg = formatMsg(normalized)
    if (msg) toast.info(msg)
  } catch (err) {
    toast.error('失败：' + getErrText(err))
  }
}

export async function runSedCheck(wailsApp: any, drivePath: string): Promise<void> {
  if (!drivePath) {
    toast.warning('请先选择源盘再检测 SED 状态')
    return
  }
  try {
    const r = await wailsApp?.QuerySEDStatus?.(drivePath)
    if (!r) {
      toast.warning('SED 查询无返回')
      return
    }
    if (!r.available) {
      toast.warning({
        title: 'SED 检测不可用',
        description:
          (r.note || '') +
          '\n\n什么是 SED：Self-Encrypting Drive，企业级 SSD 自带的 AES-XTS 全盘硬件加密（普通家用盘 99% 不是 SED）。\n' +
          '如需验证请安装 sedutil-cli 后重启本工具。普通用户跳过即可，不影响数据扫描与恢复。',
        duration: 15000,
      })
      return
    }
    if (r.locked) {
      toast.error({
        title: 'SED 已锁定',
        description: r.note + (r.opalVersion ? `\n\nOPAL 版本：${r.opalVersion}` : ''),
        duration: 15000,
      })
    } else if (r.isSED) {
      toast.success({
        title: r.lockingEnabled ? 'SED 已启用 · 未锁定' : 'SED 支持 · 未启用 locking',
        description: r.note + (r.opalVersion ? `\n\nOPAL 版本：${r.opalVersion}` : ''),
      })
    } else {
      toast.info({ title: '磁盘不支持 TCG SED', description: r.note })
    }
  } catch (err) {
    toast.error('SED 查询失败：' + getErrText(err))
  }
}

export async function runGptRecover(wailsApp: any, drivePath: string): Promise<void> {
  if (!drivePath) {
    toast.warning('请先选择物理源盘再恢复 GPT 备份表')
    return
  }
  try {
    const parts = await wailsApp?.RecoverGPTPartitions?.(drivePath)
    if (!parts || parts.length === 0) {
      toast.info({
        title: '未找到备份 GPT 分区表',
        description:
          '可能原因：\n' +
          '  · 盘是 MBR 分区方式（老 BIOS / U 盘常见）\n' +
          '  · GPT 主表健康，无需恢复\n' +
          '  · 选的是逻辑卷而非物理盘（请切换「显示物理盘」后再试）\n' +
          '  · 盘尾最后 33 扇区的备份表也已覆写',
        duration: 12000,
      })
      return
    }
    const lines = parts.slice(0, 8).map((p: any) => {
      const name = (p.name && p.name.trim()) || p.typeName || '(未命名)'
      return `${p.index}. ${name} · ${p.sizeHuman || '?'} · LBA ${p.firstLBA}–${p.lastLBA}`
    })
    const more = parts.length > 8 ? `\n…还有 ${parts.length - 8} 个` : ''
    toast.success({
      title: `从备份 GPT 读出 ${parts.length} 个分区`,
      description:
        lines.join('\n') +
        more +
        '\n\n本工具坚持源盘只读原则不直接改写分区表；如需写回主表可使用 TestDisk 或 sgdisk --backup-from-backup。',
      duration: 25000,
    })
  } catch (err) {
    toast.error({
      title: 'GPT 备份恢复失败',
      description: getErrText(err) + '\n\n提示：GPT 备份表位于物理盘末尾，请在物理盘模式下重试。',
      duration: 15000,
    })
  }
}

export async function runApfsSnapshots(wailsApp: any, drivePath: string): Promise<void> {
  if (!drivePath) {
    toast.warning('请先选择源盘再探测 APFS 快照')
    return
  }
  await runSafeAsync(
    () => wailsApp?.ListAPFSSnapshots?.(drivePath),
    (list: any[]) =>
      !list || list.length === 0
        ? '已扫描，未发现 APFS 时光快照。\n\n仅 macOS APFS 卷（含 Time Machine / tmutil 本地快照）存在此类快照；Windows/Linux 盘不会包含。'
        : list
            .map(
              (c: any) =>
                `容器 0x${Number(c.containerOffset || 0).toString(16)}: ${c.snapshots?.length ?? 0} 个 snapshot`,
            )
            .join('\n'),
  )
}

export function openExportDiagnosticsDialog(
  wailsApp: any,
  onToolDialog: (dlg: ToolDialogConfig) => void,
): void {
  onToolDialog({
    title: '导出诊断包',
    description:
      '将最近日志 + 会话快照元数据 + 更新状态打包为 zip，方便排障。\n\n' +
      '不会包含任何磁盘扇区、用户文件或加密密钥。\n' +
      '导出位置：自动保存到桌面。',
    fields: [
      {
        key: 'notes',
        label: '可选：简述遇到的问题',
        type: 'text',
        placeholder: '例：扫描 NAS 时进度停在 9%',
        hint: '会写入诊断包 metadata，请勿包含密码或隐私信息。',
        required: false,
      },
    ],
    submitLabel: '导出诊断包',
    onSubmit: async (vals) => {
      const path = await wailsApp?.ExportDiagnosticBundle?.('', vals.notes || '')
      return `已导出：${path}`
    },
  })
}

export async function executeDirectAction(
  actionId: DirectActionId,
  ctx: ToolActionContext,
): Promise<void> {
  const {
    wailsApp,
    outputDir,
    drivePath,
    onOpenImage,
    onScanImagePath,
    onDuplicateGroups,
    onToolDialog,
  } = ctx

  switch (actionId) {
    case 'open-image':
      onOpenImage()
      return

    case 'show-onboarding':
      ctx.onShowOnboarding()
      return

    case 'export-diagnostics':
      openExportDiagnosticsDialog(wailsApp, onToolDialog)
      return

    case 'find-duplicates':
      try {
        const dir = await wailsApp?.SelectDirectory?.('选择要查重的目录')
        if (!dir) return
        toast.info({
          title: '正在扫描重复图片',
          description: `目录：${dir}\n\n正在计算感知哈希 (pHash) 并比对，大目录可能需要 1-3 分钟。\n提示：关闭此通知可随时取消后台查重。`,
          duration: 60000,
          dedupeKey: 'dup-scan-running',
          onDismiss: () => {
            wailsApp?.CancelFindDuplicateImages?.()
          },
        })
        const groups = await wailsApp?.FindDuplicateImages?.(dir, 5)
        toast.dismissByKey?.('dup-scan-running')
        if (!groups || groups.length === 0) {
          toast.info({
            title: '扫描完成 · 未找到重复图片',
            description: '目录中没有相似度超过阈值的图片组（pHash 汉明距离 ≤ 5）。',
          })
          return
        }
        onDuplicateGroups(groups)
        toast.success({
          title: `找到 ${groups.length} 组相似图片`,
          description: '已在结果窗口中打开，可逐组预览并清理。',
        })
      } catch (err) {
        toast.dismissByKey?.('dup-scan-running')
        toast.error('查重失败：' + getErrText(err))
      }
      return

    case 'schedule-backup':
      onToolDialog({
        title: '计划定时备份',
        description:
          '在操作系统计划任务中注册每日定时备份（Windows robocopy / macOS & Linux rsync）。\n' +
          '目标目录必须位于与源目录不同的物理磁盘上，避免单盘故障导致源数据与备份同时丢失。',
        fields: [
          {
            key: 'src',
            label: '源目录（需要备份的目录）',
            type: 'directory',
            pickerTitle: '选择要备份的源目录',
            defaultValue: outputDir || '',
            placeholder: '例：D:\\recovered 或 /Users/xxx/Documents',
            required: true,
          },
          {
            key: 'dst',
            label: '目标目录（另一块物理盘）',
            type: 'directory',
            pickerTitle: '选择备份目标目录',
            placeholder: '例：E:\\backup\\daily',
            hint: '必须与源目录在不同物理盘上',
            required: true,
          },
          {
            key: 'hour',
            label: '每日执行小时（0–23）',
            type: 'number',
            defaultValue: '2',
            placeholder: '2',
            hint: '默认凌晨 2 点在系统空闲时执行',
            required: true,
          },
        ],
        submitLabel: '安装定时任务',
        onSubmit: async (vals) => {
          const hour = parseInt(vals.hour, 10)
          if (Number.isNaN(hour) || hour < 0 || hour > 23) {
            throw new Error('小时必须是 0–23 之间的整数')
          }
          await wailsApp?.ScheduleBackup?.(vals.src, vals.dst, hour)
          return (
            `定时备份任务已安装\n\n任务名：DataRecoveryBackup\n` +
            `时间：每天 ${String(hour).padStart(2, '0')}:00\n` +
            `源：${vals.src}\n→ 目标：${vals.dst}`
          )
        },
      })
      return

    case 'export-timeline':
      onToolDialog({
        title: '导出时间线 (mactime / bodyfile)',
        description:
          '将当前扫描结果导出为 SleuthKit mactime bodyfile，配合 mactime 命令可还原文件 MACB 事件时间线。',
        fields: [
          {
            key: 'dir',
            label: '输出目录',
            type: 'directory',
            pickerTitle: '选择时间线导出目录',
            defaultValue: outputDir || '',
            required: true,
          },
        ],
        submitLabel: '导出',
        onSubmit: async (vals) => {
          const p = await wailsApp?.ExportTimeline?.(vals.dir, 'mactime')
          return `已导出：${p}`
        },
      })
      return

    case 'export-dfxml':
      onToolDialog({
        title: '导出 DFXML 取证报告',
        description:
          '生成数字取证行业标准 DFXML 报告，包含文件名、大小、物理偏移 byte runs、来源与 SHA-256。',
        fields: [
          {
            key: 'dir',
            label: '输出目录',
            type: 'directory',
            pickerTitle: '选择 DFXML 导出目录',
            defaultValue: outputDir || '',
            required: true,
          },
        ],
        submitLabel: '导出',
        onSubmit: async (vals) => {
          const p = await wailsApp?.ExportDFXML?.(vals.dir)
          return `已导出：${p}`
        },
      })
      return

    case 'build-custody':
      onToolDialog({
        title: '生成证据保管链 (custody.json)',
        description:
          '递归计算恢复输出目录中所有文件的 SHA-256，生成包含操作员、时间、源盘与哈希清单的 custody.json。',
        fields: [
          {
            key: 'dir',
            label: '恢复输出目录',
            type: 'directory',
            pickerTitle: '选择已恢复的输出目录',
            defaultValue: outputDir || '',
            required: true,
          },
          {
            key: 'operator',
            label: '操作员（可选）',
            type: 'text',
            placeholder: '姓名 / 工号（私人使用可留空）',
            required: false,
          },
        ],
        submitLabel: '生成保管链',
        onSubmit: async (vals) => {
          const p = await wailsApp?.BuildCustody?.(vals.dir, drivePath || '', vals.operator || '')
          return `已生成：${p}`
        },
      })
      return

    case 'verify-custody':
      onToolDialog({
        title: '校验证据保管链',
        description:
          '重新计算目录下所有文件的 SHA-256 并与 custody.json 比对，发现缺失、新增或被篡改的文件。',
        fields: [
          {
            key: 'dir',
            label: '含 custody.json 的目录',
            type: 'directory',
            pickerTitle: '选择含 custody.json 的目录',
            defaultValue: outputDir || '',
            required: true,
          },
        ],
        submitLabel: '开始校验',
        onSubmit: async (vals) => {
          const probs = await wailsApp?.VerifyCustody?.(vals.dir)
          if (!probs || probs.length === 0) {
            return '保管链完整 — 所有文件 SHA-256 均与 custody.json 一致。'
          }
          return `发现 ${probs.length} 处异常：\n` + probs.join('\n')
        },
      })
      return

    case 'load-nsrl':
      onToolDialog({
        title: '载入 NSRL 已知良性 Hash 库',
        description:
          '载入 NIST NSRL（NSRLFile.txt / SleuthKit hashdb），后续扫描将自动隐藏已知操作系统与常见软件文件，让真实用户数据浮现。',
        fields: [
          {
            key: 'path',
            label: 'NSRL Hash 文件',
            type: 'file',
            pickerTitle: '选择 NSRL hash 库文件',
            fileFilterName: 'NSRL hash 库',
            fileFilterExt: '*.txt;*.csv;*.tsv',
            placeholder: '点击右侧按钮选择 NSRLFile.txt',
            required: true,
          },
        ],
        submitLabel: '载入库',
        onSubmit: async (vals) => {
          const n = await wailsApp?.LoadNSRLDatabase?.(vals.path)
          return `已载入 ${n?.toLocaleString?.() || n} 条已知良性 hash`
        },
      })
      return

    case 'lookup-vt':
      onToolDialog({
        title: 'VirusTotal 哈希情报查询',
        description:
          '仅在您主动提交时使用您提供的 API Key 查询单个文件的 SHA-256 检出报告，不会上传文件本体。',
        fields: [
          {
            key: 'sha256',
            label: '文件 SHA-256（64 位十六进制）',
            type: 'text',
            placeholder: '输入 64 位 SHA-256 哈希值',
            required: true,
          },
          {
            key: 'apiKey',
            label: 'VirusTotal API Key',
            type: 'password',
            placeholder: '仅用于本次请求，不会持久化存储',
            required: true,
          },
        ],
        submitLabel: '查询情报',
        onSubmit: async (vals) => {
          const rep = await wailsApp?.LookupVirusTotal?.(vals.sha256.trim(), vals.apiKey.trim())
          if (!rep) return '未在 VirusTotal 中找到该哈希记录。'
          return (
            `检出统计：恶意 ${rep.malicious ?? 0} · 可疑 ${rep.suspicious ?? 0} · 无害 ${rep.harmless ?? 0} · 未检出 ${rep.undetected ?? 0}` +
            (rep.permalink ? `\n详情：${rep.permalink}` : '')
          )
        },
      })
      return

    case 'mount-advice':
      onToolDialog({
        title: '网络镜像挂载建议',
        description:
          '输入 SMB / NFS / iSCSI 远程共享 URL，生成对应操作系统的安全只读挂载命令。挂载完成后可使用「打开磁盘镜像扫描」加载。',
        fields: [
          {
            key: 'url',
            label: '远程共享 URL',
            type: 'text',
            defaultValue: 'smb://',
            placeholder: 'smb://192.168.1.100/share 或 nfs://10.0.0.1:/export',
            required: true,
          },
        ],
        submitLabel: '生成挂载步骤',
        onSubmit: async (vals) => {
          const adv = await wailsApp?.SuggestNetworkMount?.(vals.url)
          if (!adv || adv.length === 0) return '没有匹配的挂载方案（请检查 URL 协议）。'
          return adv.map((a: any) => `${a.method}:\n${(a.steps || []).join('\n')}`).join('\n\n')
        },
      })
      return

    case 'ios-discover':
      await runSafeAsync(
        () => wailsApp?.DiscoverIOSBackups?.(),
        (list: any[]) => {
          if (!list || list.length === 0) {
            return '未发现本机 iOS 备份（默认目录：~/Library/Application Support/MobileSync/Backup/ 或 %AppData%\\Apple Computer\\MobileSync\\Backup\\）'
          }
          return (
            `发现 ${list.length} 个 iOS 备份：\n` +
            list
              .map(
                (b: any) =>
                  `  • ${b.deviceName || '未命名'} (iOS ${b.iosVersion || '?'}) ${b.encrypted ? '[加密]' : '[明文]'} - ${b.path}`,
              )
              .join('\n')
          )
        },
      )
      return

    case 'ios-scan':
      onToolDialog({
        title: 'iOS 本地备份扫描',
        description:
          '选择 iTunes / Finder 的 iOS 备份 UUID 目录（包含 Manifest.plist / Manifest.db 的那一层）。',
        fields: [
          {
            key: 'path',
            label: 'iOS 备份目录',
            type: 'directory',
            pickerTitle: '选择 iOS 备份目录',
            placeholder: '~/Library/Application Support/MobileSync/Backup/<UUID>',
            required: true,
          },
          {
            key: 'pwd',
            label: '备份密码（加密备份必填，明文留空）',
            type: 'password',
            placeholder: '明文备份请留空',
            required: false,
          },
        ],
        submitLabel: '启动扫描',
        onSubmit: async (vals) => {
          await wailsApp?.StartIOSBackupScan?.(vals.path, vals.pwd || '')
          return 'iOS 备份扫描已启动，请在任务面板查看进度。'
        },
      })
      return

    case 'android-ab':
      try {
        const path = await wailsApp?.SelectAndroidBackup?.()
        if (!path) return
        const info = await wailsApp?.InspectAndroidBackup?.(path)
        if (!info?.encrypted) {
          await wailsApp?.StartAndroidBackupScan?.(path, '')
          toast.success({ title: 'Android .ab 扫描已启动', description: path })
          return
        }
        onToolDialog({
          title: 'Android .ab 加密备份扫描',
          description: `选中的 .ab 备份已加密，请输入 adb backup 时设置的密码。\n\n文件：${path}`,
          fields: [
            {
              key: 'pwd',
              label: '.ab 加密备份密码',
              type: 'password',
              placeholder: '输入备份密码（仅用于本次内存解密）',
              required: true,
            },
          ],
          submitLabel: '解密并扫描',
          onSubmit: async (vals) => {
            await wailsApp?.StartAndroidBackupScan?.(path, vals.pwd)
            return `已启动扫描：${path}`
          },
        })
      } catch (err) {
        toast.error('Android .ab 扫描失败：' + getErrText(err))
      }
      return

    case 'adb-devices':
      await runSafeAsync(
        () => wailsApp?.MTPListDevices?.(),
        (list: any[]) => {
          if (!list || list.length === 0) {
            return '未发现 Android 设备。\n请确认：1. 手机已开启 USB 调试；2. 已连接数据线；3. 已在手机端点击「允许 USB 调试」。'
          }
          return (
            `发现 ${list.length} 个 Android 设备：\n` +
            list
              .map((d: any) => `  • ${d.model || d.serial} (${d.state}) ${d.product || ''}`)
              .join('\n')
          )
        },
      )
      return

    case 'bad-sectors':
      try {
        const list = (await wailsApp?.GetBadSectors?.()) || []
        if (!Array.isArray(list) || list.length === 0) {
          toast.info({
            title: '暂无坏道记录',
            description: '当前扫描尚未遇到无法读取的坏扇区（或尚未执行磁盘扫描）。',
            dedupeKey: 'bad-sectors-empty',
          })
          return
        }
        const totalBytes = list.reduce((acc: number, s: any) => acc + Number(s?.size || 0), 0)
        const lines = list.slice(0, 10).map((s: any, idx: number) => {
          const off = Number(s?.offset || 0).toString(16)
          const sz = Number(s?.size || 0)
          const reason = s?.err ? ` · ${s.err}` : ''
          return `${idx + 1}. 0x${off} (${sz} B)${reason}`
        })
        const more = list.length > 10 ? `\n…还有 ${list.length - 10} 处坏扇区` : ''
        toast.warning({
          title: `检测到 ${list.length} 处坏扇区（共 ${(totalBytes / 1024).toFixed(1)} KB）`,
          description:
            lines.join('\n') +
            more +
            '\n\n建议尽快使用「整盘制作 .img 镜像」备份抢救数据，避免坏道继续扩散。',
          duration: 20000,
        })
      } catch (err) {
        toast.error('获取坏道报告失败：' + getErrText(err))
      }
      return

    case 'unschedule-backup':
      if (
        !globalThis.confirm?.('确认卸载操作系统计划任务中的每日定时备份（DataRecoveryBackup）？')
      ) {
        return
      }
      try {
        await wailsApp?.UnscheduleBackup?.()
        toast.success({
          title: '已取消定时备份',
          description: '操作系统计划任务中的 DataRecoveryBackup 已移除。',
        })
      } catch (err) {
        toast.error('取消定时备份失败：' + getErrText(err))
      }
      return

    case 'mounted-remote-images':
      try {
        const imgs = (await wailsApp?.FindMountedRemoteImages?.()) || []
        if (!Array.isArray(imgs) || imgs.length === 0) {
          toast.info({
            title: '未发现已挂载的远程磁盘镜像',
            description:
              '请先将含 .img / .raw / .dd / .vhd / .dmg 的 SMB / NFS / iSCSI 共享挂载到本机，或使用「网络镜像挂载建议」生成只读挂载命令。',
            duration: 10000,
          })
          return
        }
        const shown = imgs
          .slice(0, 8)
          .map((p: string) => `  • ${p}`)
          .join('\n')
        const more = imgs.length > 8 ? `\n…共 ${imgs.length} 个镜像` : ''
        toast.success({
          title: `发现 ${imgs.length} 个远程挂载镜像`,
          description: shown + more,
          duration: 15000,
          action: onScanImagePath
            ? {
                label: '立即扫描首个镜像',
                onClick: () => onScanImagePath(imgs[0]),
              }
            : undefined,
        })
      } catch (err) {
        toast.error('检索远程挂载镜像失败：' + getErrText(err))
      }
      return
  }
}
