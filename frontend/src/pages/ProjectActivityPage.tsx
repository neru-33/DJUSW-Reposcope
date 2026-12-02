import { Alert, Anchor, Button, Group, Stack, Text, Title } from '@mantine/core'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { projectsApi, type ActivityFilter, type ProjectDetail } from '../api/projects'
import { useApiData } from '../api/useApiData'
import { ActivityKindBadge, ActivityLink, ActivityTime } from '../components/activity'
import { actorLabel } from '../components/activityFormat'
import { DataState } from '../components/DataState'
import { EmptyState } from '../components/states'
import type { ProjectAccess } from './projectAccess'
import { ProjectLayout } from './ProjectLayout'

const RECENT = 5
const NO_FILTER: ActivityFilter = { from: null, to: null, kind: null, actor: null, repo_id: null }

/** 최근 활동 5개. 기간 선택과 관계없이 최신 5개다. */
function RecentActivity({ project, empty, notice }: { project: ProjectDetail; empty: ReactNode; notice: ReactNode }) {
  const list = useApiData(
    (signal) => projectsApi.activities(project.id, NO_FILTER, 1, RECENT, signal),
    `activities:recent:${project.id}`,
  )
  return (
    <DataState data={list} onRetry={list.reload}>
      {({ items }) =>
        items.length === 0 ? (
          empty
        ) : (
          <>
            {notice}
            <section className="panel panel-body" aria-labelledby="recent-activity">
              <Group justify="space-between" mb={12}>
                <Title order={3} id="recent-activity">
                  최근 활동
                </Title>
                <Anchor component={Link} to={`/projects/${project.id}/activity/all`} size="sm">
                  전체 활동 보기
                </Anchor>
              </Group>
              <ul className="activity-list">
                {items.map((activity) => (
                  <li key={activity.id}>
                    <Group gap="xs" wrap="nowrap" align="flex-start">
                      <ActivityKindBadge kind={activity.kind} />
                      <div className="activity-main">
                        <ActivityLink activity={activity} />
                        <Text size="xs" c="dimmed">
                          {actorLabel(activity)}, {activity.repo_full_name}, <ActivityTime value={activity.occurred_at} />
                        </Text>
                      </div>
                    </Group>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )
      }
    </DataState>
  )
}

function ActivityDashboard({ project, access }: { project: ProjectDetail; access: ProjectAccess }) {
  const backfilling = project.repos.some((repo) => repo.collect_status === 'BACKFILLING')
  let empty: ReactNode
  if (project.repos.length === 0) {
    empty = (
      <EmptyState
        message={
          access.canEdit
            ? '연결한 저장소가 없습니다. 저장소를 연결하면 GitHub 활동을 모아 보여 줍니다.'
            : '연결한 저장소가 없습니다. 팀장이 저장소를 연결하면 활동이 표시됩니다.'
        }
        action={
          access.canEdit && (
            <Button component={Link} to={`/projects/${project.id}/repos`} variant="default">
              저장소 연결
            </Button>
          )
        }
      />
    )
  } else if (backfilling) {
    empty = <EmptyState message="연결한 저장소의 과거 기록을 가져오는 중입니다. 끝나면 활동이 표시됩니다." />
  } else {
    empty = <EmptyState message="아직 수집한 활동이 없습니다. 연결한 저장소에 커밋, PR, 이슈, 리뷰가 생기면 표시됩니다." />
  }

  return (
    <Stack gap="lg">
      <Title order={2}>활동</Title>
      <RecentActivity
        project={project}
        empty={empty}
        notice={
          backfilling && (
            <Alert color="brand" title="과거 기록을 가져오는 중입니다">
              끝날 때까지 일부 활동이 빠져 있을 수 있습니다.
            </Alert>
          )
        }
      />
    </Stack>
  )
}

/** V-7 활동. 기준: docs/screen-flow.md 5장 프로젝트 안, docs/ui-guide.md 6장 대시보드 */
export function ProjectActivityPage() {
  return (
    <ProjectLayout tab="activity">
      {(project, access) => <ActivityDashboard project={project} access={access} />}
    </ProjectLayout>
  )
}
