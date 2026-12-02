import { BarChart } from '@mantine/charts'
import '@mantine/charts/styles.css'
import { Alert, Anchor, Button, Group, Stack, Table, Text, Title } from '@mantine/core'
import { DateInput } from '@mantine/dates'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import {
  projectsApi,
  type ActivityCounts,
  type ActivityFilter,
  type ActivityKind,
  type ActivityPeriod,
  type ProjectDetail,
  type ProjectStats,
} from '../api/projects'
import { useApiData } from '../api/useApiData'
import { ActivityKindBadge, ActivityLink, ActivityTime } from '../components/activity'
import { activityKinds, actorLabel } from '../components/activityFormat'
import { DataState } from '../components/DataState'
import { EmptyState } from '../components/states'
import type { ProjectAccess } from './projectAccess'
import { ProjectLayout } from './ProjectLayout'

const RECENT = 5
const ALL_TIME: ActivityPeriod = { from: null, to: null }
const NO_FILTER: ActivityFilter = { ...ALL_TIME, kind: null, actor: null, repo_id: null }
const countKeys: Record<ActivityKind, keyof ActivityCounts> = {
  COMMIT: 'commits',
  PR: 'pull_requests',
  ISSUE: 'issues',
  REVIEW: 'reviews',
}
const series = activityKinds.map(({ value, label, color }) => ({ name: countKeys[value], label, color }))
const memberColumns: ActivityKind[] = ['PR', 'REVIEW', 'ISSUE', 'COMMIT']
const dateFormat = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeZone: 'Asia/Seoul' })
const numberFormat = new Intl.NumberFormat('ko-KR')

function StatsSummary({ summary }: { summary: ProjectStats['summary'] }) {
  const counts = [
    { label: '커밋', value: summary.commits },
    { label: 'PR', value: summary.pull_requests },
    { label: '이슈', value: summary.issues },
    { label: '열린 PR', value: summary.open_pull_requests },
    { label: '병합 PR', value: summary.merged_pull_requests },
  ]
  const lastActivity = summary.last_activity_at
  return (
    <dl className="panel activity-summary" aria-label="활동 요약">
      {counts.map(({ label, value }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{numberFormat.format(value)}</dd>
        </div>
      ))}
      <div>
        <dt>마지막 활동일</dt>
        <dd className="activity-date">
          {lastActivity ? <time dateTime={lastActivity}>{dateFormat.format(new Date(lastActivity))}</time> : '없음'}
        </dd>
      </div>
    </dl>
  )
}

function WeeklyChart({ weekly }: { weekly: ProjectStats['weekly'] }) {
  return (
    <section className="panel panel-body" aria-labelledby="weekly-activity">
      <Title order={3} id="weekly-activity" mb={12}>
        주간 활동 추이
      </Title>
      {weekly.length ? (
        <BarChart
          h={260}
          data={weekly}
          dataKey="week_start"
          series={series}
          type="stacked"
          withLegend
          gridAxis="x"
          tickLine="none"
          gridColor="#e8edf3"
          strokeDasharray="0"
          barProps={{ radius: 0 }}
          maxBarWidth={36}
          xAxisProps={{ minTickGap: 16, tickFormatter: (week: string) => week.slice(5).replace('-', '.') }}
          yAxisProps={{ allowDecimals: false, width: 'auto' }}
          legendProps={{ verticalAlign: 'top', itemSorter: null }}
          valueFormatter={(value) => `${numberFormat.format(value)}건`}
        />
      ) : (
        <Text c="dimmed" size="sm">
          이 기간에 집계된 주간 활동이 없습니다.
        </Text>
      )}
    </section>
  )
}

function MemberStats({ members, unlinked }: { members: ProjectStats['members']; unlinked: ActivityCounts }) {
  const rows = [...members, { ...unlinked, user_id: null, name: '미연결 작성자' }]
  return (
    <section className="panel panel-body activity-members" aria-labelledby="member-activity">
      <Title order={3} id="member-activity" mb={12}>
        팀원별 활동
      </Title>
      <Table aria-labelledby="member-activity" horizontalSpacing={6}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th scope="col">이름</Table.Th>
            {memberColumns.map((kind) => (
              <Table.Th key={kind} scope="col" ta="center">
                <ActivityKindBadge kind={kind} />
              </Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((member) => (
            <Table.Tr key={member.user_id ?? 'unlinked'}>
              <Table.Th scope="row">{member.name}</Table.Th>
              {memberColumns.map((kind) => (
                <Table.Td key={kind} ta="center">
                  {numberFormat.format(member[countKeys[kind]])}
                </Table.Td>
              ))}
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </section>
  )
}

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
  const [period, setPeriod] = useState<ActivityPeriod>(ALL_TIME)
  const stats = useApiData(
    (signal) => projectsApi.stats(project.id, period, signal),
    `stats:${project.id}:${period.from ?? ''}:${period.to ?? ''}`,
  )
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
      <Group gap="sm" align="flex-end" role="group" aria-label="통계 기간">
        <DateInput
          label="시작일"
          placeholder="전체"
          valueFormat="YYYY-MM-DD"
          clearable
          clearButtonProps={{ 'aria-label': '시작일 지우기' }}
          maxDate={period.to ?? undefined}
          value={period.from}
          onChange={(from) => setPeriod((current) => ({ ...current, from }))}
          w={144}
        />
        <DateInput
          label="종료일"
          placeholder="전체"
          valueFormat="YYYY-MM-DD"
          clearable
          clearButtonProps={{ 'aria-label': '종료일 지우기' }}
          minDate={period.from ?? undefined}
          value={period.to}
          onChange={(to) => setPeriod((current) => ({ ...current, to }))}
          w={144}
        />
      </Group>
      <DataState data={stats} onRetry={stats.reload}>
        {({ summary, weekly }) => (
          <>
            <StatsSummary summary={summary} />
            <WeeklyChart weekly={weekly} />
          </>
        )}
      </DataState>
      <div className={stats.status === 'ready' ? 'activity-details' : undefined}>
        {stats.status === 'ready' && <MemberStats members={stats.data.members} unlinked={stats.data.unlinked_actors} />}
        <Stack gap="sm">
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
      </div>
      <section className="panel panel-body" aria-labelledby="activity-counting">
        <Title order={3} id="activity-counting" mb={4}>
          집계 안내
        </Title>
        <Text size="sm" c="dimmed">
          수집 기록은 프로젝트 진행 상황을 살펴보는 참고자료입니다. 활동의 기본 단위는 PR이며, 병합 PR은 병합 시각을
          기준으로 집계합니다. 커밋 수는 모든 브랜치를 포함합니다. Squash 병합을 쓰면 작업 커밋과 병합 커밋이 함께
          집계됩니다.
        </Text>
      </section>
    </Stack>
  )
}

/** V-7 활동. 기준: docs/screen-flow.md 5장 프로젝트 안, docs/ui-guide.md 6장 대시보드 */
export function ProjectActivityPage() {
  return (
    <ProjectLayout tab="activity">
      {(project, access) => <ActivityDashboard key={project.id} project={project} access={access} />}
    </ProjectLayout>
  )
}
