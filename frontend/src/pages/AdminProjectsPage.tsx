import { Checkbox, Group, Pagination, Radio, Stack, Text, TextInput } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { useState } from 'react'
import { projectsApi, type ProjectStatus } from '../api/projects'
import { useApiData } from '../api/useApiData'
import { DataState } from '../components/DataState'
import { PageHeader, ProjectRow } from '../components/project'
import { phases } from '../components/projectFormat'
import { EmptyState } from '../components/states'

/** V-15 전체 프로젝트. 기준: docs/screen-flow.md 5장 프로젝트 목록 */
export function AdminProjectsPage() {
  const [q, setQ] = useState('')
  const [query] = useDebouncedValue(q.trim(), 300)
  const [status, setStatus] = useState<ProjectStatus | 'ALL'>('ALL')
  const [includeArchived, setIncludeArchived] = useState(false)
  const [page, setPage] = useState(1)
  const filtered = query !== '' || status !== 'ALL'

  const list = useApiData(
    (signal) => projectsApi.all({ q: query, status: status === 'ALL' ? null : status, include_archived: includeArchived, page }, signal),
    `admin-projects:${query}:${status}:${includeArchived}:${page}`,
  )

  return (
    <>
      <PageHeader title="전체 프로젝트" />
      <div className="explore-layout admin-project-layout">
        <aside aria-label="필터">
          <div className="facet">
            <Radio.Group
              label="진행 단계"
              value={status}
              onChange={(value) => {
                setStatus(value as ProjectStatus | 'ALL')
                setPage(1)
              }}
            >
              <Stack className="admin-project-phases" gap={8} mt={10}>
                <Radio value="ALL" label="전체" size="sm" />
                {phases.map((phase) => (
                  <Radio key={phase.value} value={phase.value} label={phase.label} size="sm" />
                ))}
              </Stack>
            </Radio.Group>
          </div>
          <div className="facet">
            <Checkbox
              label="보관된 프로젝트 포함"
              size="sm"
              checked={includeArchived}
              onChange={(event) => {
                setIncludeArchived(event.currentTarget.checked)
                setPage(1)
              }}
            />
          </div>
        </aside>

        <div>
          <TextInput
            type="search"
            aria-label="프로젝트 이름 검색"
            placeholder="프로젝트 이름 검색"
            value={q}
            onChange={(event) => {
              setQ(event.currentTarget.value)
              setPage(1)
            }}
            mb={16}
          />
          <DataState data={list} onRetry={list.reload}>
            {({ items, total, size }) => items.length === 0 ? (
              <EmptyState
                message={filtered ? '조건에 맞는 프로젝트가 없습니다. 검색어나 진행 단계를 바꿔 보세요.' : '등록된 프로젝트가 없습니다.'}
              />
            ) : (
              <>
                <ul className="explore-list">
                  {items.map((project) => (
                    <ProjectRow key={project.id} project={project} to={`/projects/${project.id}`} view="admin" />
                  ))}
                </ul>
                <Group justify="space-between" mt={16}>
                  <Text size="sm" c="dimmed">전체 {total}개</Text>
                  {total > size && <Pagination total={Math.ceil(total / size)} value={page} onChange={setPage} size="sm" />}
                </Group>
              </>
            )}
          </DataState>
        </div>
      </div>
    </>
  )
}
