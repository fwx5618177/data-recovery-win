import React, { useState } from 'react'
import { IconX } from '../../icons'

const TASK_KIND_META: Record<string, { icon: string; color: string; title: string }> = {
  'android-dump': { icon: '💽', color: '#3b82f6', title: 'Android 块级 dump' },
  'adb-pull': { icon: '📂', color: '#8b5cf6', title: 'ADB 拉手机目录' },
  'ios-backup': { icon: '🍎', color: '#10b981', title: 'iOS 系统级备份' },
  'ptp-pull': { icon: '📷', color: '#f59e0b', title: 'PTP 数码相机' },
  'disk-dump': { icon: '💾', color: '#ef4444', title: '整盘镜像 dump' },
}

// kind → backend Cancel<X> IPC method 名（v2.5.1 加）
const TASK_KIND_CANCEL_IPC: Record<string, string> = {
  'android-dump': 'CancelAndroidDump',
  'adb-pull': 'CancelMTPPull',
  'ios-backup': 'CancelIOSBackup',
  'ptp-pull': 'CancelPTPPull',
  'disk-dump': 'CancelDiskDump',
}

// 任务对象 shape（in-flight 和 history 共用）
export interface MobileTask {
  kind: string
  label: string
  startedAt: number
  completedAt?: number
  progress?: number // bytes 已完成；-1 = 不确定
  totalBytes?: number // 已知总字节
  done?: boolean
  error?: string
  id?: string // 历史 task 用唯一 id
}

interface TasksSidebarProps {
  tasks: Map<string, MobileTask>
  history?: MobileTask[]
  collapsed: boolean
  onToggleCollapsed: () => void
  onDismiss: (kind: string) => void
  onDismissHistory?: (id: string) => void
  onCancel?: (kind: string) => Promise<void> | void
}

export function TasksSidebar({
  tasks,
  history,
  collapsed,
  onToggleCollapsed,
  onDismiss,
  onDismissHistory,
  onCancel,
}: TasksSidebarProps) {
  // **Hooks 必须全部在条件 return 之前调用** —— React Rules of Hooks。
  // 历史 bug (v2.7.0)：在 `if (... && collapsed) return null` 后再调
  // useReducer / useEffect → 用户点折叠按钮时 hook 数量从 3 变 1 → 白屏：
  //   "Rendered fewer hooks than expected"
  // 修复：所有 hooks 顶到函数最前；早返回之前不能再调任何 hook。
  const [tab, setTab] = React.useState<'active' | 'history'>('active')
  const [, force] = React.useReducer((x: number) => x + 1, 0)

  const inflight = Array.from(tasks.values()).sort(
    (a, b) => (a.startedAt || 0) - (b.startedAt || 0),
  )
  const histList = history || []
  // v2.8.17 Issue 3 修复：之前 collapsed=true 且空列表时面板完全消失，用户无法重新打开。
  // 现在用户可以从顶栏 🗂 任务 按钮切换 collapsed 状态。这里逻辑保持原样：
  //   - collapsed=false（展开）→ 永远显示（即使空，给用户"无进行中任务"的反馈）
  //   - collapsed=true（折叠）+ 空列表 → 隐藏（节省屏幕空间，反正没东西展示）
  // 用户从顶栏按钮 setTasksSidebarCollapsed(false) 即可重新唤起面板。
  const shouldHide = inflight.length === 0 && histList.length === 0 && collapsed

  // 本地时钟刷新（让 elapsed 显示走起来；每秒 tick 一次）
  // 关键：useEffect 也必须在 early return 之前；折叠或隐藏时直接 return（cleanup OK）
  React.useEffect(() => {
    if (shouldHide || collapsed || inflight.length === 0) return
    const id = setInterval(force, 1000)
    return () => clearInterval(id)
  }, [shouldHide, collapsed, inflight.length])

  // 所有 hooks 调过了，现在可以条件渲染
  if (shouldHide) return null

  const list = tab === 'active' ? inflight : histList

  return (
    <div
      style={{
        position: 'fixed',
        left: 0,
        top: 64,
        bottom: 0,
        width: collapsed ? 36 : 300,
        background: 'var(--bg-surface)',
        boxShadow: collapsed
          ? 'inset -1px 0 0 0 var(--border)'
          : 'inset -1px 0 0 0 var(--border), 2px 0 12px rgba(0,0,0,0.08)',
        transition: 'width 0.2s ease-out',
        zIndex: 80,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: collapsed ? '8px 4px' : '10px 12px',
          boxShadow: 'inset 0 -1px 0 0 var(--border)',
        }}
      >
        {!collapsed && <div style={{ fontSize: 12, fontWeight: 600 }}>🗂 任务</div>}
        <button
          className="btn btn--sm btn--ghost"
          onClick={onToggleCollapsed}
          title={collapsed ? '展开' : '折叠'}
          style={{ padding: '0 6px', fontSize: 14 }}
        >
          {collapsed ? '›' : '‹'}
        </button>
      </div>

      {!collapsed && (
        <>
          {/* Tab 切换 */}
          <div
            style={{
              display: 'flex',
              gap: 6,
              padding: '8px 8px',
              boxShadow: 'inset 0 -1px 0 0 var(--border)',
            }}
          >
            <button
              onClick={() => setTab('active')}
              style={{
                flex: 1,
                padding: '5px 0',
                fontSize: 11,
                fontWeight: 600,
                borderRadius: 6,
                background: tab === 'active' ? 'var(--accent-soft)' : 'transparent',
                color: tab === 'active' ? 'var(--accent)' : 'var(--text-muted)',
                border:
                  tab === 'active' ? '1px solid var(--accent-border)' : '1px solid transparent',
                cursor: 'pointer',
              }}
            >
              进行中 ({inflight.length})
            </button>
            <button
              onClick={() => setTab('history')}
              style={{
                flex: 1,
                padding: '5px 0',
                fontSize: 11,
                fontWeight: 600,
                borderRadius: 6,
                background: tab === 'history' ? 'var(--accent-soft)' : 'transparent',
                color: tab === 'history' ? 'var(--accent)' : 'var(--text-muted)',
                border:
                  tab === 'history' ? '1px solid var(--accent-border)' : '1px solid transparent',
                cursor: 'pointer',
              }}
            >
              历史 ({histList.length})
            </button>
          </div>

          <div style={{ overflowY: 'auto', flex: 1, padding: '8px' }}>
            {list.length === 0 ? (
              <div className="muted" style={{ fontSize: 11, padding: 8, textAlign: 'center' }}>
                {tab === 'active' ? (
                  <>
                    无进行中任务
                    <div style={{ marginTop: 6, fontSize: 10, opacity: 0.7 }}>
                      启动 Android dump / iOS 备份 / PTP 拉取 / 镜像 dump 后出现在这里
                    </div>
                  </>
                ) : (
                  <>
                    最近 5 分钟无完成的任务
                    <div style={{ marginTop: 6, fontSize: 10, opacity: 0.7 }}>
                      完成 5 分钟以上的任务自动清理
                    </div>
                  </>
                )}
              </div>
            ) : (
              list.map((t) => (
                <TaskCard
                  key={t.id || t.kind}
                  task={t}
                  isHistory={tab === 'history'}
                  onDismiss={() =>
                    tab === 'history' ? onDismissHistory?.(t.id ?? t.kind) : onDismiss?.(t.kind)
                  }
                  onCancel={() => onCancel?.(t.kind)}
                />
              ))
            )}
          </div>
        </>
      )}
    </div>
  )
}

// 单任务卡片（in-flight 或 history）
function TaskCard({
  task,
  isHistory,
  onDismiss,
  onCancel,
}: {
  task: MobileTask
  isHistory: boolean
  onDismiss: () => void
  onCancel: () => void
}) {
  const meta = TASK_KIND_META[task.kind] || { icon: '🔄', color: '#6b7280', title: task.kind }
  const elapsed = task.startedAt
    ? Math.floor(((task.completedAt || Date.now()) - task.startedAt) / 1000)
    : 0
  const fmtElapsed = elapsed >= 60 ? `${Math.floor(elapsed / 60)}m ${elapsed % 60}s` : `${elapsed}s`
  const canCancel = !isHistory && !task.done && TASK_KIND_CANCEL_IPC[task.kind]
  const isError = !!task.error

  return (
    <div
      style={{
        background: isError
          ? 'var(--bg-danger-soft, #fee2e2)'
          : task.done
            ? 'var(--bg-inset)'
            : 'var(--bg-inset)',
        border: `1px solid ${isError ? 'var(--danger-border)' : task.done ? 'var(--success-border)' : 'var(--border)'}`,
        borderRadius: 8,
        padding: '8px 10px',
        marginBottom: 8,
        fontSize: 11,
        opacity: isHistory ? 0.85 : 1,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
        <span style={{ fontSize: 13 }}>{meta.icon}</span>
        <span style={{ flex: 1, fontWeight: 600, fontSize: 11 }}>{meta.title}</span>
        {canCancel && (
          <button
            onClick={() => {
              if (globalThis.confirm?.(`确定取消 ${meta.title}?\n（已传输的部分会保留）`)) {
                onCancel?.()
              }
            }}
            style={{
              border: '1px solid var(--danger)',
              background: 'transparent',
              color: 'var(--danger)',
              cursor: 'pointer',
              fontSize: 10,
              padding: '1px 6px',
              borderRadius: 3,
              marginRight: 2,
            }}
            title="取消任务（停止 backend 子进程）"
          >
            🛑 取消
          </button>
        )}
        <button
          onClick={onDismiss}
          style={{
            border: 'none',
            background: 'transparent',
            cursor: 'pointer',
            fontSize: 12,
            color: 'var(--text-muted)',
            padding: '0 4px',
          }}
          title="关闭卡片"
        >
          ✕
        </button>
      </div>
      <div style={{ fontSize: 11, marginBottom: 6, color: 'var(--text)' }}>{task.label}</div>
      {!task.done && !isHistory && (
        <>
          {typeof task.progress === 'number' &&
          task.progress > 0 &&
          typeof task.totalBytes === 'number' &&
          task.totalBytes > 0 ? (
            <div className="progress" style={{ height: 4 }}>
              <div
                className="progress__fill"
                style={{ width: `${Math.min(100, (task.progress / task.totalBytes) * 100)}%` }}
              />
            </div>
          ) : (
            <div className="progress" style={{ height: 4 }}>
              <div
                className="progress__fill"
                style={{ width: '100%', animation: 'progressPulse 2s ease-in-out infinite' }}
              />
            </div>
          )}
        </>
      )}
      {elapsed > 0 && (
        <div className="muted" style={{ fontSize: 10, marginTop: 4 }}>
          {isHistory ? '用时' : '已用'} {fmtElapsed}
          {isHistory && task.completedAt && (
            <span style={{ marginLeft: 8 }}>
              · {Math.floor((Date.now() - task.completedAt) / 1000 / 60)} 分钟前
            </span>
          )}
        </div>
      )}
      {task.error && (
        <div style={{ fontSize: 10, color: 'var(--danger)', marginTop: 4 }}>{task.error}</div>
      )}
    </div>
  )
}
