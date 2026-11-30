import { Group, Pagination, Radio, Stack, Text, TextInput } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { projectsApi, type ProjectStatus, type PublicSort } from '../api/projects'
import { useApiData } from '../api/useApiData'
import { DataState } from '../components/DataState'
import { PageHeader, ProjectRow } from '../components/project'
import { phases } from '../components/projectFormat'
import { EmptyState } from '../components/states'

const sorts: { value: PublicSort; label: string }[] = [
  { value: 'recent_activity', label: '최근 활동순' },
  { value: 'name', label: '이름순' },
  { value: 'created', label: '최근 등록순' },
]

const PAGE_SIZE = 50

/** V-19 둘러보기. 기준: docs/screen-flow.md 5장 프로젝트 목록, docs/ui-guide.md 6장 목록(줄 목록과 왼쪽 필터) */
export function ExplorePage() {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [query] = useDebouncedValue(q.trim(), 300)
  const [status, setStatus] = useState<ProjectStatus | 'ALL'>('ALL')
  const [sort, setSort] = useState<PublicSort>('recent_activity')
  const [page, setPage] = useState(1)
  const filtered = query !== '' || status !== 'ALL'

  const list = useApiData(
    (signal) => projectsApi.public({ q: query, status: status === 'ALL' ? null : status, sort, page }, signal),
    `explore:${query}:${status}:${sort}:${page}`,
  )

  return (
    <>
      <PageHeader title="둘러보기" description="다른 팀이 학생 모두에게 공개한 프로젝트의 소개와 활동을 볼 수 있습니다." />
      <div className="explore-layout">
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
              <Stack gap={8} mt={10}>
                <Radio value="ALL" label="전체" size="sm" />
                {phases.map((p) => (
                  <Radio key={p.value} value={p.value} label={p.label} size="sm" />
                ))}
              </Stack>
            </Radio.Group>
          </div>
          <div className="facet">
            <Radio.Group
              label="정렬"
              value={sort}
              onChange={(value) => {
                setSort(value as PublicSort)
                setPage(1)
              }}
            >
              <Stack gap={8} mt={10}>
                {sorts.map((s) => (
                  <Radio key={s.value} value={s.value} label={s.label} size="sm" />
                ))}
              </Stack>
            </Radio.Group>
          </div>
        </aside>

        <div>
          <TextInput
            placeholder="프로젝트 이름, 팀 이름, 설명 검색"
            aria-label="검색"
            value={q}
            onChange={(event) => {
              setQ(event.currentTarget.value)
              setPage(1)
            }}
            mb={16}
          />
          <DataState data={list} onRetry={list.reload}>
            {(result) =>
              result.items.length === 0 ? (
                <EmptyState
                  message={filtered ? '조건에 맞는 공개 프로젝트가 없습니다. 검색어나 진행 단계를 바꿔 보세요.' : '아직 공개된 프로젝트가 없습니다.'}
                />
              ) : (
                <>
                  <ul className="explore-list">
                    {result.items.map((p) => (
                      <ProjectRow key={p.id} project={p} onOpen={() => navigate(`/projects/${p.id}`)} />
                    ))}
                  </ul>
                  <Group justify="space-between" mt={16}>
                    <Text size="sm" c="dimmed">
                      전체 {result.total}개
                    </Text>
                    {result.total > PAGE_SIZE && (
                      <Pagination total={Math.ceil(result.total / PAGE_SIZE)} value={page} onChange={setPage} size="sm" />
                    )}
                  </Group>
                </>
              )
            }
          </DataState>
        </div>
      </div>
    </>
  )
}
