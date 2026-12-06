// 工具分类目录：严格与后端真实 Wails IPC 能力 1:1 映射，无假工具 / 死按钮。

export type CategoryId = 'local' | 'remote' | 'backup' | 'external' | 'forensic' | 'other'
export type Locale = 'zh' | 'en'

export type ScanMode = 'quick' | 'deep' | 'full'

export type DiskToolMode = 'scan' | 'smart' | 'dump' | 'gpt' | 'sed' | 'apfs' | 'bitlocker'

export type ModalId =
  | 'cloud'
  | 'nas-smb'
  | 'nas-nfs'
  | 'android-dump'
  | 'ios-backup'
  | 'ptp-camera'
  | 'adb-pull'
  | 'disk-dump'
  | 'ocr-search'
  | 'multi-disk-scan'
  | 'encrypted-volume'
  | 'raid-assemble'

export type DirectActionId =
  | 'open-image'
  | 'ios-discover'
  | 'ios-scan'
  | 'android-ab'
  | 'schedule-backup'
  | 'adb-devices'
  | 'mount-advice'
  | 'export-timeline'
  | 'export-dfxml'
  | 'build-custody'
  | 'verify-custody'
  | 'load-nsrl'
  | 'lookup-vt'
  | 'find-duplicates'
  | 'export-diagnostics'
  | 'bad-sectors'
  | 'unschedule-backup'
  | 'mounted-remote-images'
  | 'show-onboarding'

export interface CategoryDef {
  id: CategoryId
  name: Record<Locale, string>
  description: Record<Locale, string>
  iconName: 'HardDrive' | 'Server' | 'Archive' | 'Plug' | 'Fingerprint' | 'Wrench'
  colorKey: 'blue' | 'green' | 'amber' | 'purple' | 'red' | 'slate'
}

export type ToolTarget =
  | {
      kind: 'disk'
      diskMode: DiskToolMode
      scanMode?: ScanMode
      includeDeletedPartitions?: boolean
      preferPhysical?: boolean
      preferRemovable?: boolean
    }
  | {
      kind: 'modal'
      modalId: ModalId
    }
  | {
      kind: 'action'
      actionId: DirectActionId
    }

export interface ToolDef {
  id: string
  categoryId: CategoryId
  name: Record<Locale, string>
  description: Record<Locale, string>
  iconName: string
  badge?: Record<Locale, string>
  target: ToolTarget
}

export const CATEGORIES: CategoryDef[] = [
  {
    id: 'local',
    name: { zh: '本地硬盘', en: 'Local Disk' },
    description: {
      zh: '快速/深度扫描、分区表修复、镜像克隆与 SMART 检测',
      en: 'Quick/deep scan, GPT recovery, disk imaging & SMART health',
    },
    iconName: 'HardDrive',
    colorKey: 'blue',
  },
  {
    id: 'remote',
    name: { zh: '远程硬盘', en: 'Remote & NAS' },
    description: {
      zh: 'NAS SMB/NFS 共享扫描、云盘同步备份与网络挂载',
      en: 'NAS SMB/NFS scanning, cloud sync roots & remote mount guides',
    },
    iconName: 'Server',
    colorKey: 'green',
  },
  {
    id: 'backup',
    name: { zh: '备份镜像文件', en: 'Backup & Images' },
    description: {
      zh: '磁盘镜像 (.img/.dd/.vhd)、iOS/Android 备份与定时备份',
      en: 'Disk images (.img/.dd/.vhd), iOS/Android backups & scheduler',
    },
    iconName: 'Archive',
    colorKey: 'amber',
  },
  {
    id: 'external',
    name: { zh: '外部设备', en: 'External Devices' },
    description: {
      zh: 'U 盘/SD 卡、Android ADB/Root Dump、iOS 直连与 PTP 相机',
      en: 'USB/SD cards, Android ADB/Root dump, iOS USB & PTP cameras',
    },
    iconName: 'Plug',
    colorKey: 'purple',
  },
  {
    id: 'forensic',
    name: { zh: '取证工具', en: 'Forensics' },
    description: {
      zh: '时间线、DFXML、证据保管链、NSRL 过滤与 BitLocker 解锁',
      en: 'Timeline, DFXML, custody chain, NSRL filter & BitLocker unlock',
    },
    iconName: 'Fingerprint',
    colorKey: 'red',
  },
  {
    id: 'other',
    name: { zh: '其他工具', en: 'Other Tools' },
    description: {
      zh: 'OCR 图片搜字、重复图片清理、诊断日志与使用引导',
      en: 'OCR text search, duplicate images, diagnostics & onboarding',
    },
    iconName: 'Wrench',
    colorKey: 'slate',
  },
]

export const TOOLS: ToolDef[] = [
  // ── 1. 本地硬盘 (local) ─────────────────────────────────────
  {
    id: 'local-full-scan',
    categoryId: 'local',
    name: { zh: '智能完整扫描', en: 'Smart Full Scan' },
    description: {
      zh: '结合文件系统元数据解析与文件签名雕刻，兼顾速度与完整度，适合绝大多数误删与格式化场景。',
      en: 'Combines filesystem metadata parsing with signature carving for best balance of speed and recovery rate.',
    },
    iconName: 'Zap',
    badge: { zh: '推荐', en: 'Recommended' },
    target: { kind: 'disk', diskMode: 'scan', scanMode: 'full', includeDeletedPartitions: false },
  },
  {
    id: 'local-quick-scan',
    categoryId: 'local',
    name: { zh: '快速扫描恢复', en: 'Quick Scan' },
    description: {
      zh: '快速扫描 NTFS/exFAT/FAT/APFS/ext4 目录表与 MFT 记录，数秒定位近期删除文件。',
      en: 'Rapidly parses NTFS/exFAT/FAT/APFS/ext4 metadata tables to locate recently deleted files in seconds.',
    },
    iconName: 'ScanSearch',
    target: { kind: 'disk', diskMode: 'scan', scanMode: 'quick', includeDeletedPartitions: false },
  },
  {
    id: 'local-deep-scan',
    categoryId: 'local',
    name: { zh: '深度签名雕刻', en: 'Deep Carving Scan' },
    description: {
      zh: '逐扇区扫描裸数据与文件魔数签名，支持损坏文件系统与重度格式化后的照片/文档/视频找回。',
      en: 'Sector-by-sector signature carving for heavily formatted or corrupted volumes.',
    },
    iconName: 'FileSearch',
    target: { kind: 'disk', diskMode: 'scan', scanMode: 'deep', includeDeletedPartitions: false },
  },
  {
    id: 'local-deleted-partition',
    categoryId: 'local',
    name: { zh: '丢失分区深度找回', en: 'Deleted Partition Recovery' },
    description: {
      zh: '开启全盘已删除分区搜寻模式，适合重装系统、重新分区或分区表丢失后的跨分区找回。',
      en: 'Full-disk search for deleted/lost partitions after OS reinstall or repartitioning.',
    },
    iconName: 'HardDriveDownload',
    target: {
      kind: 'disk',
      diskMode: 'scan',
      scanMode: 'full',
      includeDeletedPartitions: true,
      preferPhysical: true,
    },
  },
  {
    id: 'local-multi-disk',
    categoryId: 'local',
    name: { zh: '多盘并行扫描', en: 'Multi-Disk Parallel Scan' },
    description: {
      zh: '同时选择多块磁盘或镜像并行扫描，充分利用多核与独立总线带宽，提升批量排查效率。',
      en: 'Scan multiple drives concurrently with configurable worker parallelism.',
    },
    iconName: 'Layers',
    target: { kind: 'modal', modalId: 'multi-disk-scan' },
  },
  {
    id: 'local-disk-dump',
    categoryId: 'local',
    name: { zh: '整盘镜像克隆 (.img)', en: 'Disk Image Dump (.img)' },
    description: {
      zh: '将源盘只读扇区完整转存为 .img 镜像文件，保护故障原盘避免二次读写损伤。',
      en: 'Read-only sector dump of a drive into a .img file to protect failing hardware.',
    },
    iconName: 'Copy',
    target: { kind: 'disk', diskMode: 'dump', preferPhysical: true },
  },
  {
    id: 'local-smart',
    categoryId: 'local',
    name: { zh: 'S.M.A.R.T. 健康检测', en: 'S.M.A.R.T. Health Check' },
    description: {
      zh: '读取物理硬盘温度、通电时长、重映射坏扇区与摇摆扇区指标，评估原盘物理风险。',
      en: 'Inspect drive temperature, power-on hours, reallocated and pending sectors.',
    },
    iconName: 'Activity',
    target: { kind: 'disk', diskMode: 'smart', preferPhysical: true },
  },
  {
    id: 'local-gpt-recover',
    categoryId: 'local',
    name: { zh: 'GPT 备份表恢复', en: 'GPT Backup Table Check' },
    description: {
      zh: '读取物理盘末尾 33 扇区的备份 GPT 分区表，诊断主分区表损坏时的原始分区布局。',
      en: 'Reads the trailing backup GPT header and partition entries on physical disks.',
    },
    iconName: 'Table',
    target: { kind: 'disk', diskMode: 'gpt', preferPhysical: true },
  },
  {
    id: 'local-raid-detect',
    categoryId: 'local',
    name: { zh: 'RAID 阵列探测与重组扫描', en: 'RAID Detect & Virtual Assembly' },
    description: {
      zh: '自动探测 mdadm 超级块，支持只读虚拟重组 RAID 0 / RAID 1 / RAID 5（含降级缺盘）并直接扫描恢复。',
      en: 'Detects mdadm superblocks and virtually assembles RAID 0/1/5 (including degraded arrays) for read-only scanning.',
    },
    iconName: 'Layers',
    target: { kind: 'modal', modalId: 'raid-assemble' },
  },
  {
    id: 'local-bad-sectors',
    categoryId: 'local',
    name: { zh: '坏扇区跳过记录', en: 'Bad Sector Report' },
    description: {
      zh: '查看最近一次扫描中弹性读盘器自动跳过的坏道偏移、长度与错误原因，辅助评估物理损伤。',
      en: 'Inspect bad sectors skipped by the resilient reader during the latest scan.',
    },
    iconName: 'AlertTriangle',
    target: { kind: 'action', actionId: 'bad-sectors' },
  },
  {
    id: 'local-sed-status',
    categoryId: 'local',
    name: { zh: 'SED OPAL 锁定检测', en: 'SED OPAL Lock Status' },
    description: {
      zh: '检测企业级自加密硬盘 (TCG OPAL) 的硬件锁定状态，排查为何全盘读出为全零或乱码。',
      en: 'Check TCG OPAL hardware self-encryption lock state on enterprise SSDs.',
    },
    iconName: 'Lock',
    target: { kind: 'disk', diskMode: 'sed', preferPhysical: true },
  },
  {
    id: 'local-apfs-snapshots',
    categoryId: 'local',
    name: { zh: 'APFS 时光快照探测', en: 'APFS Snapshots' },
    description: {
      zh: '枚举 macOS APFS 容器与 Time Machine 本地快照时间点，定位删除前的历史状态。',
      en: 'Inspect APFS containers and Time Machine local snapshots on macOS disks.',
    },
    iconName: 'Clock',
    target: { kind: 'disk', diskMode: 'apfs' },
  },

  // ── 2. 远程硬盘 (remote) ────────────────────────────────────
  {
    id: 'remote-nas-smb',
    categoryId: 'remote',
    name: { zh: 'NAS SMB 共享扫描', en: 'NAS SMB Scan' },
    description: {
      zh: '支持局域网 mDNS 自动发现群晖/威联通等 NAS，直连 SMB 共享目录扫描并恢复。',
      en: 'Discover LAN NAS hosts via mDNS and scan SMB shares directly.',
    },
    iconName: 'Network',
    badge: { zh: '常用', en: 'Popular' },
    target: { kind: 'modal', modalId: 'nas-smb' },
  },
  {
    id: 'remote-nas-nfs',
    categoryId: 'remote',
    name: { zh: 'NAS NFSv3 共享扫描', en: 'NAS NFSv3 Scan' },
    description: {
      zh: '内置原生 NFSv3 + Portmap RPC 客户端，免系统挂载直接扫描 Linux/NAS 导出目录。',
      en: 'Built-in NFSv3 + Portmap client to scan remote Linux/NAS exports without OS mounting.',
    },
    iconName: 'Share2',
    target: { kind: 'modal', modalId: 'nas-nfs' },
  },
  {
    id: 'remote-cloud',
    categoryId: 'remote',
    name: { zh: '云盘同步备份扫描', en: 'Cloud Sync Scan' },
    description: {
      zh: '发现并扫描本机 iCloud、OneDrive、Google Drive、Dropbox、MEGA、Nextcloud 等本地缓存与备份。',
      en: 'Discover and scan local sync roots for iCloud, OneDrive, Google Drive, Dropbox & more.',
    },
    iconName: 'Cloud',
    target: { kind: 'modal', modalId: 'cloud' },
  },
  {
    id: 'remote-mount-advice',
    categoryId: 'remote',
    name: { zh: '网络镜像挂载建议', en: 'Remote Mount Guide' },
    description: {
      zh: '针对 SMB / NFS / iSCSI 远程路径生成对应操作系统的安全只读挂载命令与操作步骤。',
      en: 'Generate safe OS-specific mount commands for SMB, NFS and iSCSI image URLs.',
    },
    iconName: 'Globe',
    target: { kind: 'action', actionId: 'mount-advice' },
  },
  {
    id: 'remote-mounted-images',
    categoryId: 'remote',
    name: { zh: '已挂载远程镜像探测', en: 'Mounted Remote Images' },
    description: {
      zh: '自动检索 /Volumes、/mnt 等已挂载网络卷中的 .img / .raw / .vhd 磁盘镜像并一键扫描。',
      en: 'Discover disk images located on mounted network volumes (/Volumes, /mnt) for scanning.',
    },
    iconName: 'Disc',
    target: { kind: 'action', actionId: 'mounted-remote-images' },
  },

  // ── 3. 备份镜像文件 (backup) ────────────────────────────────
  {
    id: 'backup-open-image',
    categoryId: 'backup',
    name: { zh: '打开磁盘镜像扫描', en: 'Open Disk Image' },
    description: {
      zh: '直接加载 .img / .raw / .dd / .vhd / .vhdx / .vmdk / .e01 等镜像文件，无需管理员权限。',
      en: 'Load .img, .raw, .dd, .vhd, .vhdx, .vmdk or .e01 disk images directly without elevation.',
    },
    iconName: 'Disc',
    badge: { zh: '推荐', en: 'Recommended' },
    target: { kind: 'action', actionId: 'open-image' },
  },
  {
    id: 'backup-ios-discover',
    categoryId: 'backup',
    name: { zh: '发现本机 iOS 备份', en: 'Discover iOS Backups' },
    description: {
      zh: '自动检索本机 iTunes / Finder MobileSync 目录中的 iPhone/iPad 备份及其加密状态。',
      en: 'Locate local iTunes/Finder MobileSync backups and inspect encryption status.',
    },
    iconName: 'Smartphone',
    target: { kind: 'action', actionId: 'ios-discover' },
  },
  {
    id: 'backup-ios-scan',
    categoryId: 'backup',
    name: { zh: 'iOS 备份目录扫描', en: 'Scan iOS Backup' },
    description: {
      zh: '解析明文或加密的 iOS 本地备份（支持输入备份密码解密），提取照片、消息与通讯录。',
      en: 'Parse plain or encrypted local iOS backups to extract photos, messages & contacts.',
    },
    iconName: 'Box',
    target: { kind: 'action', actionId: 'ios-scan' },
  },
  {
    id: 'backup-android-ab',
    categoryId: 'backup',
    name: { zh: 'Android .ab 备份扫描', en: 'Android .ab Backup' },
    description: {
      zh: '解析 Android adb backup 生成的 .ab 备份文件，支持 PBKDF2-SHA1 + AES 加密备份解密。',
      en: 'Inspect and scan Android .ab backups including encrypted archives.',
    },
    iconName: 'Archive',
    target: { kind: 'action', actionId: 'android-ab' },
  },
  {
    id: 'backup-schedule',
    categoryId: 'backup',
    name: { zh: '计划定时备份', en: 'Scheduled Backup' },
    description: {
      zh: '注册系统级每日定时任务（Windows Task Scheduler / macOS & Linux crontab），自动备份重要目录。',
      en: 'Configure a daily OS-level backup task via robocopy or rsync to another physical disk.',
    },
    iconName: 'RotateCcw',
    target: { kind: 'action', actionId: 'schedule-backup' },
  },
  {
    id: 'backup-unschedule',
    categoryId: 'backup',
    name: { zh: '取消定时备份计划', en: 'Cancel Scheduled Backup' },
    description: {
      zh: '移除此前通过本工具注册的系统级每日自动备份计划任务。',
      en: 'Remove the OS-level daily scheduled backup task registered by this tool.',
    },
    iconName: 'Clock',
    target: { kind: 'action', actionId: 'unschedule-backup' },
  },

  // ── 4. 外部设备 (external) ──────────────────────────────────
  {
    id: 'external-removable',
    categoryId: 'external',
    name: { zh: 'U 盘 / SD 卡 / 移动硬盘', en: 'USB / SD / External Drive' },
    description: {
      zh: '针对可移动存储介质进行只读扫描恢复，支持 FAT32 / exFAT / NTFS 误删与格式损坏修复。',
      en: 'Read-only recovery for USB flash drives, SD cards and external HDD/SSDs.',
    },
    iconName: 'Usb',
    badge: { zh: '常用', en: 'Popular' },
    target: {
      kind: 'disk',
      diskMode: 'scan',
      scanMode: 'full',
      preferRemovable: true,
    },
  },
  {
    id: 'external-adb-devices',
    categoryId: 'external',
    name: { zh: '检测 ADB 手机设备', en: 'Detect ADB Devices' },
    description: {
      zh: '检测通过 USB 调试连接的 Android 手机与平板状态，快速确认连接是否就绪。',
      en: 'List connected Android devices over USB debugging.',
    },
    iconName: 'Smartphone',
    target: { kind: 'action', actionId: 'adb-devices' },
  },
  {
    id: 'external-adb-pull',
    categoryId: 'external',
    name: { zh: 'ADB 拉取手机目录', en: 'ADB Pull Directory' },
    description: {
      zh: '免 Root 通过 ADB 拉取手机相册、微信/文档目录到本地工作区并自动发起恢复扫描。',
      en: 'Pull Android directories over ADB without root and launch recovery scan.',
    },
    iconName: 'HardDrive',
    target: { kind: 'modal', modalId: 'adb-pull' },
  },
  {
    id: 'external-android-dump',
    categoryId: 'external',
    name: { zh: 'Android Root 块级 Dump', en: 'Android Root Block Dump' },
    description: {
      zh: '对已 Root 的 Android 设备执行分区块级镜像提取，深度找回已彻底删除的数据。',
      en: 'Block-level partition imaging for rooted Android devices.',
    },
    iconName: 'Terminal',
    target: { kind: 'modal', modalId: 'android-dump' },
  },
  {
    id: 'external-ios-usb',
    categoryId: 'external',
    name: { zh: 'iOS USB 直连触发备份', en: 'iOS USB Direct Backup' },
    description: {
      zh: '通过 libimobiledevice 直接触发已连接 iPhone/iPad 的完整本地备份，随后自动扫描。',
      en: 'Trigger a direct USB backup on connected iOS devices via libimobiledevice.',
    },
    iconName: 'Disc3',
    target: { kind: 'modal', modalId: 'ios-backup' },
  },
  {
    id: 'external-ptp-camera',
    categoryId: 'external',
    name: { zh: '数码相机 PTP 拉照片', en: 'PTP Camera Pull' },
    description: {
      zh: '借助 gphoto2 通过 PTP 协议拉取单反/微单相机存储的照片与 RAW 文件并扫描。',
      en: 'Pull photos and RAW images from connected PTP cameras via gphoto2.',
    },
    iconName: 'Camera',
    target: { kind: 'modal', modalId: 'ptp-camera' },
  },

  // ── 5. 取证工具 (forensic) ──────────────────────────────────
  {
    id: 'forensic-encrypted-unlock',
    categoryId: 'forensic',
    name: { zh: 'VeraCrypt / LUKS / FileVault 解锁', en: 'VeraCrypt / LUKS / FileVault Unlock' },
    description: {
      zh: '支持 VeraCrypt（容器/系统全盘加密/PIM）、Linux LUKS1/LUKS2 与 macOS FileVault 内存透明解密扫描。',
      en: 'Unlock and scan VeraCrypt (container/system/PIM), LUKS1/2 and macOS FileVault volumes.',
    },
    iconName: 'Lock',
    badge: { zh: '高级', en: 'Pro' },
    target: { kind: 'modal', modalId: 'encrypted-volume' },
  },
  {
    id: 'forensic-bitlocker',
    categoryId: 'forensic',
    name: { zh: 'BitLocker / 加密卷解锁', en: 'BitLocker & Encrypted Volumes' },
    description: {
      zh: '探测磁盘上的 BitLocker / FileVault / APFS 加密卷，支持 48 位恢复密钥或内存镜像 (hiberfil.sys) 内存透明解密。',
      en: 'Detect encrypted volumes and unlock BitLocker via 48-digit recovery key or memory image.',
    },
    iconName: 'Shield',
    badge: { zh: '取证', en: 'Forensic' },
    target: { kind: 'disk', diskMode: 'bitlocker', preferPhysical: true },
  },
  {
    id: 'forensic-timeline',
    categoryId: 'forensic',
    name: { zh: '导出时间线 (mactime)', en: 'Export Timeline (mactime)' },
    description: {
      zh: '将扫描发现的全部文件按 MACB 时间戳导出为 SleuthKit mactime bodyfile，还原事件脉络。',
      en: 'Export discovered file timestamps in SleuthKit mactime bodyfile format.',
    },
    iconName: 'Rewind',
    target: { kind: 'action', actionId: 'export-timeline' },
  },
  {
    id: 'forensic-dfxml',
    categoryId: 'forensic',
    name: { zh: '导出 DFXML 取证报告', en: 'Export DFXML Report' },
    description: {
      zh: '生成符合数字取证标准的 DFXML 报告，包含文件名、大小、物理 byte runs 与 SHA-256。',
      en: 'Generate standard Digital Forensics XML report with byte runs and SHA-256 hashes.',
    },
    iconName: 'Code2',
    target: { kind: 'action', actionId: 'export-dfxml' },
  },
  {
    id: 'forensic-custody-build',
    categoryId: 'forensic',
    name: { zh: '生成证据保管链', en: 'Build Chain of Custody' },
    description: {
      zh: '递归计算已恢复输出目录中每个文件的 SHA-256 并生成 custody.json 完整性清单。',
      en: 'Compute SHA-256 hashes recursively and generate a custody.json manifest.',
    },
    iconName: 'Lock',
    target: { kind: 'action', actionId: 'build-custody' },
  },
  {
    id: 'forensic-custody-verify',
    categoryId: 'forensic',
    name: { zh: '校验证据保管链', en: 'Verify Chain of Custody' },
    description: {
      zh: '重算输出目录所有文件哈希并与 custody.json 逐项比对，检测任何增删或篡改痕迹。',
      en: 'Re-hash recovered files against custody.json to detect tampering or missing items.',
    },
    iconName: 'Eye',
    target: { kind: 'action', actionId: 'verify-custody' },
  },
  {
    id: 'forensic-nsrl',
    categoryId: 'forensic',
    name: { zh: '载入 NSRL 已知良性库', en: 'Load NSRL Hash DB' },
    description: {
      zh: '载入 NIST NSRL 系统软件哈希库，扫描结果自动过滤已知系统文件，聚焦真实用户数据。',
      en: 'Load NIST NSRL hash sets to automatically filter out known benign OS files.',
    },
    iconName: 'Database',
    target: { kind: 'action', actionId: 'load-nsrl' },
  },
  {
    id: 'forensic-vt',
    categoryId: 'forensic',
    name: { zh: 'VirusTotal 哈希查询', en: 'VirusTotal Lookup' },
    description: {
      zh: '按需使用您的 API Key 查询可疑文件 SHA-256 的威胁情报结果（仅手动触发时联网）。',
      en: 'Query VirusTotal reputation for a SHA-256 hash using your own API key on demand.',
    },
    iconName: 'Gauge',
    target: { kind: 'action', actionId: 'lookup-vt' },
  },

  // ── 6. 其他工具 (other) ─────────────────────────────────────
  {
    id: 'other-ocr',
    categoryId: 'other',
    name: { zh: 'OCR 图片文字搜索', en: 'OCR Image Search' },
    description: {
      zh: '对恢复目录中的大量扫描件、截图与发票图片进行 OCR 识别，按关键字秒级检索目标图片。',
      en: 'Run OCR across recovered screenshots, receipts and scans to search by text.',
    },
    iconName: 'FileSearch',
    target: { kind: 'modal', modalId: 'ocr-search' },
  },
  {
    id: 'other-duplicates',
    categoryId: 'other',
    name: { zh: '查找重复 / 相似图片', en: 'Duplicate Image Finder' },
    description: {
      zh: '基于感知哈希 (pHash) 识别恢复目录中的重复与高度相似照片，一键预览并清理冗余。',
      en: 'Find exact and near-duplicate photos via perceptual hashing with batch cleanup.',
    },
    iconName: 'GitCompare',
    target: { kind: 'action', actionId: 'find-duplicates' },
  },
  {
    id: 'other-diagnostics',
    categoryId: 'other',
    name: { zh: '导出诊断日志包', en: 'Export Diagnostic Bundle' },
    description: {
      zh: '将运行日志与会话元数据打包为桌面 zip（不含磁盘扇区或隐私文件），便于快速排障。',
      en: 'Bundle app logs and session metadata into a zip on your Desktop (no user files included).',
    },
    iconName: 'PieChart',
    target: { kind: 'action', actionId: 'export-diagnostics' },
  },
  {
    id: 'other-onboarding',
    categoryId: 'other',
    name: { zh: '新手使用引导', en: 'Onboarding Guide' },
    description: {
      zh: '重新打开初次使用向导，查看核心能力说明与当前系统环境权限检测结果。',
      en: 'Reopen the interactive welcome walkthrough and environment check.',
    },
    iconName: 'Wrench',
    target: { kind: 'action', actionId: 'show-onboarding' },
  },
]

export function getCategoryById(id: CategoryId | null | undefined): CategoryDef | undefined {
  if (!id) return undefined
  return CATEGORIES.find((c) => c.id === id)
}

export function getToolsByCategory(categoryId: CategoryId | null | undefined): ToolDef[] {
  if (!categoryId) return []
  return TOOLS.filter((t) => t.categoryId === categoryId)
}

export function getToolById(toolId: string | null | undefined): ToolDef | undefined {
  if (!toolId) return undefined
  return TOOLS.find((t) => t.id === toolId)
}

function normalizeSearchText(text: string): string {
  return text.toLowerCase().replace(/[.\s_-]+/g, '')
}

export function searchTools(query: string, locale: Locale): ToolDef[] {
  const q = query.trim().toLowerCase()
  if (!q) return TOOLS
  const compactQ = normalizeSearchText(q)
  return TOOLS.filter((tool) => {
    const cat = getCategoryById(tool.categoryId)
    const haystack = [
      tool.id,
      tool.name[locale],
      tool.name.zh,
      tool.name.en,
      tool.description[locale],
      cat?.name[locale] ?? '',
    ]
      .join(' ')
      .toLowerCase()
    return (
      haystack.includes(q) ||
      (compactQ.length > 0 && normalizeSearchText(haystack).includes(compactQ))
    )
  })
}
