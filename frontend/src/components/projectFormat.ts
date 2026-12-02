import type { DeliverableKind, ProjectStatus } from '../api/projects'

export const deliverableKinds: Record<DeliverableKind, string> = {
  DOCUMENT: '문서',
  SLIDES: '발표자료',
  DEMO_VIDEO: '시연 영상',
  REPOSITORY: '저장소',
  OTHER: '기타',
}

/** 진행 단계와 색. 기준: docs/ui-guide.md 3장 진행 단계 */
export const phases: { value: ProjectStatus; label: string; color: string }[] = [
  { value: 'PLANNING', label: '기획', color: 'gray' },
  { value: 'DEVELOPMENT', label: '개발', color: 'brand' },
  { value: 'VERIFICATION', label: '검증', color: 'signal' },
  { value: 'DONE', label: '완료', color: 'done' },
]

export function phaseOf(status: ProjectStatus) {
  return phases.find((p) => p.value === status) ?? phases[0]
}

const DAY = 24 * 60 * 60 * 1000

/** 마지막 활동 시각을 짧게 표시한다. 예: `오늘 14:20`, `3일 전`, `2주 전`, `2026-09-01` */
export function formatLastActivity(value: string | null, now = new Date()): string {
  if (!value) return '없음'
  const at = new Date(value)
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (at.getTime() >= startOfToday) {
    return `오늘 ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
  }
  const days = Math.ceil((startOfToday - at.getTime()) / DAY)
  if (days <= 1) return '어제'
  if (days < 7) return `${days}일 전`
  if (days < 35) return `${Math.floor(days / 7)}주 전`
  return formatDate(at)
}

export function formatDate(value: Date | string): string {
  const at = typeof value === 'string' ? new Date(value) : value
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
}

export const roleLabel = { LEADER: '팀장', MEMBER: '팀원' } as const
