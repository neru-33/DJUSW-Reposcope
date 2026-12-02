import { Button, Group, NativeSelect, Pagination, Stack, Table, Text, Title } from '@mantine/core'
import { DateInput } from '@mantine/dates'
import { useState } from 'react'
import { projectsApi, type ActivityFilter, type ActivityKind, type ProjectDetail } from '../api/projects'
import { useApiData } from '../api/useApiData'
import { ActivityKindBadge, ActivityLink, ActivityTime } from '../components/activity'
import { activityKinds, actorLabel } from '../components/activityFormat'
import { DataState } from '../components/DataState'
import { EmptyState } from '../components/states'
import { ProjectLayout } from './ProjectLayout'

const PAGE_SIZE = 50
const NO_FILTER: ActivityFilter = { from: null, to: null, kind: null, actor: null, repo_id: null }

/** 표 위 한 줄 필터. 기간, 종류, 작성자, 저장소. */
function Filters({
  project,
  filter,
  onChange,
}: {
  project: ProjectDetail
  filter: ActivityFilter
  onChange: (filter: ActivityFilter) => void
}) {
  const set = (changes: Partial<ActivityFilter>) => onChange({ ...filter, ...changes })
  return (
    <Group gap="sm" align="flex-end" className="activity-filters" role="group" aria-label="활동 조건">
      <DateInput
        label="시작일"
        placeholder="전체"
        valueFormat="YYYY-MM-DD"
        clearable
        maxDate={filter.to ?? undefined}
        value={filter.from}
        onChange={(value) => set({ from: value })}
        w={150}
      />
      <DateInput
        label="종료일"
        placeholder="전체"
        valueFormat="YYYY-MM-DD"
        clearable
        minDate={filter.from ?? undefined}
        value={filter.to}
        onChange={(value) => set({ to: value })}
        w={150}
      />
      <NativeSelect
        label="종류"
        value={filter.kind ?? ''}
        onChange={(event) => set({ kind: (event.currentTarget.value || null) as ActivityKind | null })}
        data={[{ value: '', label: '전체' }, ...activityKinds.map((k) => ({ value: k.value, label: k.label }))]}
        w={120}
      />
      <NativeSelect
        label="작성자"
        value={filter.actor ?? ''}
        onChange={(event) => set({ actor: event.currentTarget.value || null })}
        data={[
          { value: '', label: '전체' },
          ...project.members.map((m) => ({ value: m.login, label: `${m.name} (${m.login})` })),
        ]}
        w={200}
      />
      <NativeSelect
        label="저장소"
        value={filter.repo_id === null ? '' : String(filter.repo_id)}
        onChange={(event) => set({ repo_id: event.currentTarget.value ? Number(event.currentTarget.value) : null })}
        data={[
          { value: '', label: '전체' },
          ...project.repos.map((r) => ({ value: String(r.repo_id), label: r.full_name })),
        ]}
        w={220}
      />
    </Group>
  )
}

function AllActivity({ project }: { project: ProjectDetail }) {
  const [filter, setFilter] = useState<ActivityFilter>(NO_FILTER)
  const [page, setPage] = useState(1)
  const key = JSON.stringify(filter)
  const list = useApiData(
    (signal) => projectsApi.activities(project.id, filter, page, PAGE_SIZE, signal),
    `activities:${project.id}:${key}:${page}`,
  )
  const filtered = key !== JSON.stringify(NO_FILTER)

  return (
    <Stack gap="lg">
      <Title order={2}>전체 활동</Title>
      <Filters
        project={project}
        filter={filter}
        onChange={(next) => {
          setFilter(next)
          setPage(1)
        }}
      />
      <DataState data={list} onRetry={list.reload}>
        {({ items, size, total }) =>
          items.length === 0 ? (
            <EmptyState
              message={filtered ? '조건에 맞는 활동이 없습니다. 조건을 바꿔 보세요.' : '아직 수집한 활동이 없습니다.'}
              action={
                filtered && (
                  <Button
                    variant="default"
                    onClick={() => {
                      setFilter(NO_FILTER)
                      setPage(1)
                    }}
                  >
                    조건 초기화
                  </Button>
                )
              }
            />
          ) : (
            <div className="panel panel-body">
              <Table.ScrollContainer minWidth={760}>
                <Table aria-label="활동 목록">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>종류</Table.Th>
                      <Table.Th>제목</Table.Th>
                      <Table.Th>작성자</Table.Th>
                      <Table.Th>저장소</Table.Th>
                      <Table.Th>시각</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {items.map((activity) => (
                      <Table.Tr key={activity.id}>
                        <Table.Td>
                          <ActivityKindBadge kind={activity.kind} />
                        </Table.Td>
                        <Table.Td>
                          <ActivityLink activity={activity} />
                        </Table.Td>
                        <Table.Td>{actorLabel(activity)}</Table.Td>
                        <Table.Td>{activity.repo_full_name}</Table.Td>
                        <Table.Td className="nowrap">
                          <ActivityTime value={activity.occurred_at} />
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
              <Group justify="space-between" mt="md">
                <Text size="sm" c="dimmed">
                  전체 {total}건
                </Text>
                {total > size && <Pagination total={Math.ceil(total / size)} value={page} onChange={setPage} />}
              </Group>
            </div>
          )
        }
      </DataState>
    </Stack>
  )
}

/** V-8 전체 활동. 기준: docs/screen-flow.md 5장 프로젝트 안, docs/feature-spec.md R-8 */
export function ProjectAllActivityPage() {
  return <ProjectLayout tab="activity">{(project) => <AllActivity project={project} />}</ProjectLayout>
}
