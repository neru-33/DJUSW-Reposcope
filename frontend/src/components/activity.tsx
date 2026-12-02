import { Anchor, Badge } from '@mantine/core'
import type { Activity, ActivityKind } from '../api/projects'
import { activityKindOf, activityTitle } from './activityFormat'

export function ActivityKindBadge({ kind }: { kind: ActivityKind }) {
  const item = activityKindOf(kind)
  // 좁은 표 칸에서도 글자가 잘리지 않게 줄어들지 않는다.
  return (
    <Badge color={item.color} miw="max-content">
      {item.label}
    </Badge>
  )
}

/** 제목을 누르면 GitHub의 해당 활동을 새 탭으로 연다. 링크가 없으면 제목만 보인다. */
export function ActivityLink({ activity }: { activity: Activity }) {
  if (!activity.url) return <span>{activityTitle(activity)}</span>
  return (
    <Anchor href={activity.url} target="_blank" rel="noreferrer">
      {activityTitle(activity)}
    </Anchor>
  )
}

const dateTime = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })

export function ActivityTime({ value }: { value: string }) {
  return <time dateTime={value}>{dateTime.format(new Date(value))}</time>
}
