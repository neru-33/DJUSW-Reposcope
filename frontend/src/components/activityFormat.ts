import type { Activity, ActivityKind } from '../api/projects'

/** 활동 종류 이름과 색. 차트와 배지에서 같은 색을 쓴다. 기준: docs/ui-guide.md 3장 활동 종류 */
export const activityKinds: { value: ActivityKind; label: string; color: string }[] = [
  { value: 'COMMIT', label: '커밋', color: 'gray' },
  { value: 'PR', label: 'PR', color: 'brand' },
  { value: 'ISSUE', label: '이슈', color: 'signal' },
  { value: 'REVIEW', label: '리뷰', color: 'violet' },
]

export function activityKindOf(kind: ActivityKind) {
  return activityKinds.find((k) => k.value === kind) ?? activityKinds[0]
}

/** 팀원과 연결되지 않은 작성자는 `미연결 작성자`로 표시한다. 기준: docs/api-spec.md 9장 */
export function actorLabel(activity: Activity): string {
  return activity.actor_name ?? '미연결 작성자'
}

/** 리뷰는 제목이 없으므로 속한 PR 번호로 표시한다. */
export function activityTitle(activity: Activity): string {
  if (activity.title) return activity.title
  if (activity.kind === 'REVIEW' && activity.parent_ref) return `PR #${activity.parent_ref} 리뷰`
  return activity.kind === 'COMMIT' ? activity.ref.slice(0, 7) : `#${activity.ref}`
}
