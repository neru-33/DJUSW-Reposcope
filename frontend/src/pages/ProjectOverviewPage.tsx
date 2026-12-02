import { Anchor, Badge, Button, Group, Skeleton, Stack, Text, Title } from '@mantine/core'
import { lazy, Suspense } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../api/client'
import { projectsApi, type ProjectDetail } from '../api/projects'
import { useApiData } from '../api/useApiData'
import { ErrorState } from '../components/states'
import { GitHubAvatar, RepoChip } from '../components/project'
import { ProjectStatusPanel } from '../components/ProjectStatusPanel'
import { deliverableKinds, formatDate, roleLabel } from '../components/projectFormat'
import type { ProjectAccess } from './projectAccess'
import { ProjectLayout } from './ProjectLayout'

/** Markdown 표시 라이브러리는 README를 보여 줄 때만 불러온다. */
const Readme = lazy(() => import('../components/Readme').then((m) => ({ default: m.Readme })))

/** README가 없을 때 대신 보이는 설명과 안내 */
function ReadmeFallback({ project, reason, access }: { project: ProjectDetail; reason: string; access: ProjectAccess }) {
  const hint =
    reason === 'NO_PRIMARY_REPO'
      ? '연결한 저장소가 없어 README를 표시할 수 없습니다.'
      : '대표 저장소에 README가 없거나 아직 가져오지 않았습니다.'
  return (
    <div className="panel-body">
      <Stack gap="md" align="flex-start">
        {project.description ? (
          <Text style={{ whiteSpace: 'pre-line' }}>{project.description}</Text>
        ) : (
          <Text c="dimmed">등록된 설명이 없습니다.</Text>
        )}
        <Text size="sm" c="dimmed">
          {hint}
          {access.canViewAll && reason === 'NO_PRIMARY_REPO' && ' 저장소 탭에서 저장소를 연결하면 첫 저장소가 대표 저장소가 됩니다.'}
          {access.canViewAll && reason === 'NOT_FOUND' && ' 대표 저장소의 기본 브랜치에 README를 올리면 여기에 표시됩니다.'}
        </Text>
        {access.canEdit && reason === 'NO_PRIMARY_REPO' && (
          <Button component={Link} to={`/projects/${project.id}/repos`} variant="default">
            저장소 연결
          </Button>
        )}
      </Stack>
    </div>
  )
}

function ReadmePanel({ project, access }: { project: ProjectDetail; access: ProjectAccess }) {
  const id = String(project.id)
  const readme = useApiData(async (signal) => {
    try {
      return await projectsApi.readme(id, signal)
    } catch (error) {
      // README 조회가 404를 주면 README가 없는 것과 같게 표시한다.
      if (error instanceof ApiError && error.status === 404) return { available: false as const, reason: 'NOT_FOUND' as const }
      throw error
    }
  }, `readme:${id}`)

  if (readme.status === 'loading') {
    return (
      <section className="panel panel-body" aria-busy="true" aria-label="README 불러오는 중">
        <Stack gap="sm">
          <Skeleton height={24} width="50%" />
          <Skeleton height={14} />
          <Skeleton height={14} />
          <Skeleton height={14} width="70%" />
        </Stack>
      </section>
    )
  }
  if (readme.status === 'error') return <ErrorState error={readme.error} onRetry={readme.reload} />

  const data = readme.data
  if (!data.available) {
    return (
      <section className="panel" aria-label="프로젝트 설명">
        <ReadmeFallback project={project} reason={data.reason} access={access} />
      </section>
    )
  }
  return (
    <section className="panel" aria-label="README">
      <div className="panel-head">
        <Text size="sm" c="dimmed">
          대표 저장소{' '}
          <Text span fw={600} c="var(--mantine-color-text)">
            {data.repo_full_name}
          </Text>
          의 README
        </Text>
        {!data.is_private && (
          <Anchor size="sm" href={data.html_url} target="_blank" rel="noreferrer">
            GitHub에서 보기
          </Anchor>
        )}
      </div>
      <div className="panel-body readme-body">
        <Suspense fallback={<Skeleton height={120} />}>
          <Readme
            source={{ repoFullName: data.repo_full_name, isPrivate: data.is_private, path: data.path }}
            markdown={data.markdown}
          />
        </Suspense>
      </div>
    </section>
  )
}

function RecentDeliverables({ project }: { project: ProjectDetail }) {
  const id = String(project.id)
  const list = useApiData(async (signal) => {
    // 결과물 API는 오래된 결과물부터 반환한다.
    const last = await projectsApi.lastDeliverables(project.id, signal)
    const prior = last.page > 1 && last.items.length < 3
      ? (await projectsApi.deliverables(project.id, last.page - 1, signal)).items
      : []
    return [...prior, ...last.items].slice(-3).reverse()
  }, `recent-deliverables:${id}`)
  return (
    <section className="panel panel-body" aria-labelledby="recent-deliverables">
      <Group justify="space-between" mb={12}>
        <Title order={3} id="recent-deliverables">
          최근 결과물
        </Title>
        <Anchor component={Link} to={`/projects/${id}/deliverables`} size="sm">
          전체 보기
        </Anchor>
      </Group>
      {list.status === 'loading' && <Skeleton height={40} />}
      {list.status === 'error' && (
        <Text size="sm" c="dimmed">
          결과물을 불러오지 못했습니다.
        </Text>
      )}
      {list.status === 'ready' &&
        (list.data.length === 0 ? (
          <Text size="sm" c="dimmed">
            등록한 결과물이 없습니다.
          </Text>
        ) : (
          <Stack gap={10}>
            {list.data.map((d) => (
              <div key={d.id}>
                <Anchor href={d.url} target="_blank" rel="noreferrer" style={{ overflowWrap: 'anywhere' }}>
                  {d.title}
                </Anchor>
                <Text size="xs" c="dimmed">
                  {deliverableKinds[d.kind] ?? d.kind}, {formatDate(d.created_at)}
                </Text>
              </div>
            ))}
          </Stack>
        ))}
    </section>
  )
}

function Overview({ project, access, reload }: { project: ProjectDetail; access: ProjectAccess; reload: () => void }) {
  const leader = project.members.find((m) => m.role === 'LEADER')
  const period = project.starts_on || project.ends_on ? `${project.starts_on ?? ''} ~ ${project.ends_on ?? ''}` : '정하지 않음'
  return (
    <div className="overview-grid">
      <ReadmePanel project={project} access={access} />

      <Stack gap={20}>
        <section className="panel panel-body" aria-labelledby="project-facts">
          <Title order={3} id="project-facts" mb={14}>
            프로젝트 정보
          </Title>
          <dl className="facts">
            <dt>팀</dt>
            <dd>{project.team_name ?? '없음'}</dd>
            <dt>팀장</dt>
            <dd>{leader?.name ?? '없음'}</dd>
            <dt>기간</dt>
            <dd>{period}</dd>
            <dt>공개 범위</dt>
            <dd>{project.visibility === 'STUDENTS' ? '학생 모두' : '팀원에게만'}</dd>
            <dt>저장소</dt>
            <dd>
              {project.repos.length === 0 ? (
                <Text size="sm" c="dimmed">
                  연결한 저장소가 없습니다.
                </Text>
              ) : (
                <div className="repo-list">
                  {project.repos.map((r) => (
                    <RepoChip key={r.repo_id} fullName={r.full_name} isPrivate={r.is_private} primary={r.is_primary} />
                  ))}
                </div>
              )}
            </dd>
          </dl>
        </section>

        <ProjectStatusPanel project={project} canEdit={access.canEdit} onChanged={reload} />

        <section className="panel panel-body" aria-labelledby="project-members">
          <Group justify="space-between" mb={12}>
            <Title order={3} id="project-members">
              팀원
            </Title>
            <Text size="sm" c="dimmed">
              {project.members.length}명
            </Text>
          </Group>
          <Stack gap={12}>
            {project.members.map((m) => (
              <Group key={m.user_id} justify="space-between" wrap="nowrap">
                <Group gap={10} wrap="nowrap">
                  <GitHubAvatar name={m.name} githubId={m.github_id} />
                  <div>
                    <Text lh={1.3}>{m.name}</Text>
                    <Text size="xs" c="dimmed" lh={1.3}>
                      {m.login}
                    </Text>
                  </div>
                </Group>
                {m.role === 'LEADER' && <Badge color="brand">{roleLabel.LEADER}</Badge>}
              </Group>
            ))}
          </Stack>
        </section>

        {access.canViewAll && <RecentDeliverables project={project} />}
      </Stack>
    </div>
  )
}

/** V-6 프로젝트 개요. 기준: docs/screen-flow.md 5장 프로젝트 안, docs/feature-spec.md R-3 */
export function ProjectOverviewPage() {
  return (
    <ProjectLayout tab="overview">
      {(project, access, reload) => <Overview project={project} access={access} reload={reload} />}
    </ProjectLayout>
  )
}
