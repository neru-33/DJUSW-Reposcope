import { Alert, Anchor, Badge, Group, Tabs, Text, Title } from '@mantine/core'
import { useEffect, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { projectsApi, type ProjectDetail } from '../api/projects'
import type { Me } from '../api/types'
import { useApiData } from '../api/useApiData'
import { useAuth } from '../auth/context'
import { DataState } from '../components/DataState'
import { PhaseTrack, StatusBadge } from '../components/project'
import { useSetActiveMenu } from '../layout/menuContext'
import { projectAccess, type ProjectAccess } from './projectAccess'

export type ProjectTab = 'overview' | 'activity' | 'members' | 'deliverables' | 'repos' | 'settings'

const TABS: { value: ProjectTab; label: string; path: string }[] = [
  { value: 'overview', label: '개요', path: '' },
  { value: 'activity', label: '활동', path: '/activity' },
  { value: 'members', label: '팀원', path: '/members' },
  { value: 'deliverables', label: '결과물', path: '/deliverables' },
  { value: 'repos', label: '저장소', path: '/repos' },
  { value: 'settings', label: '설정', path: '/settings' },
]

function visibilityLabel(project: ProjectDetail): string {
  return project.visibility === 'STUDENTS' ? '학생 모두에게 공개' : '팀원에게만 공개'
}

function period(project: ProjectDetail): string | null {
  if (!project.starts_on && !project.ends_on) return null
  return `${project.starts_on ?? ''} ~ ${project.ends_on ?? ''}`.trim()
}

/** 상위 화면 링크. 팀원은 내 프로젝트, 다른 팀 학생은 둘러보기, 운영자는 전체 프로젝트로 간다. */
function backLink(project: ProjectDetail, me: Me | null): { to: string; label: string } {
  if (me?.user.role !== 'STUDENT') return { to: '/admin/projects', label: '전체 프로젝트' }
  if (project.my_role) return { to: '/projects', label: '내 프로젝트' }
  return { to: '/explore', label: '둘러보기' }
}

/**
 * 프로젝트 안 화면의 공통 틀. 상위 화면 링크, 제목과 상태, 탭을 두고 아래에 각 화면을 둔다.
 * 기준: docs/ui-guide.md 6장 상세, docs/screen-flow.md 3장
 */
export function ProjectLayout({
  tab,
  children,
}: {
  tab: ProjectTab
  children: (project: ProjectDetail, access: ProjectAccess, reload: () => void) => ReactNode
}) {
  const { id = '' } = useParams()
  const { state } = useAuth()
  const navigate = useNavigate()
  const detail = useApiData((signal) => projectsApi.detail(id, signal), `project:${id}`)
  const setActiveMenu = useSetActiveMenu()
  // 다른 팀 학생이 공개 프로젝트를 보면 상단 메뉴는 둘러보기를 선택한 것으로 표시한다.
  const fromExplore = detail.status === 'ready' && state.me?.user.role === 'STUDENT' && detail.data.my_role === null
  useEffect(() => {
    setActiveMenu(fromExplore ? '/explore' : null)
    return () => setActiveMenu(null)
  }, [fromExplore, setActiveMenu])

  return (
    <DataState data={detail} onRetry={detail.reload}>
      {(project) => {
        const me = state.me
        const access = projectAccess(project, me)
        const back = backLink(project, me)
        const tabs = TABS.filter((t) => {
          if (t.value === 'settings') return access.canManage
          if (!access.canViewAll) return t.value === 'overview' || t.value === 'activity'
          return true
        })
        const when = period(project)
        return (
          <div>
            <Anchor component={Link} to={back.to} size="sm" c="dimmed">
              {back.label}
            </Anchor>
            <Group justify="space-between" align="flex-end" wrap="wrap" gap={24} mt={10} mb={24}>
              <div>
                <Group gap={10} align="center">
                  <Title order={1}>{project.name}</Title>
                  <StatusBadge status={project.status} />
                  <Badge color="gray" variant="outline">
                    {visibilityLabel(project)}
                  </Badge>
                  {project.archived && (
                    <Badge color="gray" variant="filled">
                      보관됨
                    </Badge>
                  )}
                </Group>
                {(project.team_name || when) && (
                  <Group gap={20} mt={8}>
                    {project.team_name && <Text c="dimmed">{project.team_name}</Text>}
                    {when && <Text c="dimmed">{when}</Text>}
                  </Group>
                )}
              </div>
              <div className="project-phase">
                <PhaseTrack status={project.status} large />
              </div>
            </Group>

            <Tabs
              value={tab}
              onChange={(value) => {
                const target = TABS.find((t) => t.value === value)
                if (target) navigate(`/projects/${project.id}${target.path}`)
              }}
              mb={24}
            >
              <Tabs.List>
                {tabs.map((t) => (
                  <Tabs.Tab key={t.value} value={t.value}>
                    {t.label}
                  </Tabs.Tab>
                ))}
              </Tabs.List>
            </Tabs>

            {project.archived && (
              <Alert color="gray" mb={24} title="보관한 프로젝트입니다">
                내용은 볼 수만 있고 바꿀 수 없습니다.
              </Alert>
            )}

            {children(project, access, detail.reload)}
          </div>
        )
      }}
    </DataState>
  )
}
