import { Button, Group, SegmentedControl } from '@mantine/core'
import { useState } from 'react'
import { Link } from 'react-router'
import { projectsApi, type ProjectSummary } from '../api/projects'
import { useApiData } from '../api/useApiData'
import { DataState } from '../components/DataState'
import { PageHeader, ProjectCard } from '../components/project'
import { EmptyState } from '../components/states'

type Section = 'active' | 'done' | 'archived'

function sectionOf(project: ProjectSummary): Section {
  if (project.archived) return 'archived'
  return project.status === 'DONE' ? 'done' : 'active'
}

const sectionLabels: Record<Section, string> = { active: '진행 중', done: '완료', archived: '보관' }
const emptyMessages: Record<Section, string> = {
  active: '진행 중인 프로젝트가 없습니다.',
  done: '완료한 프로젝트가 없습니다.',
  archived: '보관한 프로젝트가 없습니다.',
}

function MyProjects({ items }: { items: ProjectSummary[] }) {
  const [section, setSection] = useState<Section>(
    () => (['active', 'done', 'archived'] as const).find((s) => items.some((p) => sectionOf(p) === s)) ?? 'active',
  )

  if (items.length === 0) {
    return (
      <EmptyState
        message="참여한 프로젝트가 없습니다. 프로젝트를 등록하거나 팀장에게 받은 초대 코드를 입력하세요."
        action={
          <Group gap="sm">
            <Button component={Link} to="/projects/new">
              프로젝트 등록
            </Button>
            <Button component={Link} to="/join" variant="default">
              초대 코드 입력
            </Button>
          </Group>
        }
      />
    )
  }

  const counts = { active: 0, done: 0, archived: 0 }
  items.forEach((p) => counts[sectionOf(p)]++)
  const shown = items.filter((p) => sectionOf(p) === section)

  return (
    <>
      <SegmentedControl
        mb={20}
        value={section}
        onChange={(value) => setSection(value as Section)}
        data={(Object.keys(sectionLabels) as Section[]).map((key) => ({ value: key, label: `${sectionLabels[key]} ${counts[key]}` }))}
        aria-label="프로젝트 구분"
      />
      {shown.length === 0 ? (
        <EmptyState message={emptyMessages[section]} />
      ) : (
        <div className="project-grid">
          {shown.map((p) => (
            <ProjectCard key={p.id} project={p} to={`/projects/${p.id}`} />
          ))}
        </div>
      )}
    </>
  )
}

/** V-3 내 프로젝트. 기준: docs/screen-flow.md 5장 프로젝트 목록, docs/ui-guide.md 6장 목록(카드 격자) */
export function MyProjectsPage() {
  const list = useApiData((signal) => projectsApi.mine(signal), 'my-projects')
  return (
    <>
      <PageHeader
        title="내 프로젝트"
        actions={
          <>
            <Button component={Link} to="/join" variant="default">
              초대 코드 입력
            </Button>
            <Button component={Link} to="/projects/new">
              프로젝트 등록
            </Button>
          </>
        }
      />
      <DataState data={list} onRetry={list.reload}>
        {(page) => <MyProjects items={page.items} />}
      </DataState>
    </>
  )
}
