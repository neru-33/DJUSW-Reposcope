import { Anchor, Button, Divider, Group, NativeSelect, Stack, Text, Title } from '@mantine/core'
import { useState, type ComponentProps } from 'react'
import { ApiError } from '../api/client'
import { projectsApi, type LinkedRepo, type ProjectDetail, type RepoCandidates, type RepoCollectStatus } from '../api/projects'
import { useApiData } from '../api/useApiData'
import { githubLoginUrl } from '../auth/login'
import { DataState } from '../components/DataState'
import { errorMessage } from '../components/errorMessage'
import { notifyError, notifySuccess } from '../components/notify'
import { RepoChip } from '../components/project'
import { PUBLIC_NOTICE } from '../components/projectForm'
import { ConfirmDialog, EmptyState } from '../components/states'
import { ErrorPage } from './ErrorPage'
import type { ProjectAccess } from './projectAccess'
import { ProjectLayout } from './ProjectLayout'

const collectionLabel: Record<RepoCollectStatus, string> = {
  COLLECTING: '수집 중',
  BACKFILLING: '과거 기록 가져오는 중',
  UNLINKED: '연결 해제됨',
}

const activityDateTime = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })

function RepoList({ items, onUnlink, busy }: { items: LinkedRepo[]; onUnlink?: (repo: LinkedRepo) => void; busy: boolean }) {
  if (items.length === 0) {
    return <EmptyState message="연결한 저장소가 없습니다. 저장소를 연결하려면 팀장이 GitHub App을 설치해야 합니다." />
  }

  return (
    <ul className="panel panel-body repo-entries" role="list">
      {items.map((repo) => (
        <li key={repo.repo_id}>
          <Stack gap="sm">
            <Group justify="space-between" gap="sm">
              <RepoChip fullName={repo.full_name} isPrivate={repo.is_private} primary={repo.is_primary} />
              {onUnlink && (
                <Button type="button" variant="subtle" color="danger" size="xs" disabled={busy} onClick={() => onUnlink(repo)}>
                  연결 해제
                </Button>
              )}
            </Group>
            <dl className="repo-entry-facts">
              <div>
                <dt>공개 여부</dt>
                <dd>{repo.is_private ? '비공개' : '공개'}</dd>
              </div>
              <div>
                <dt>수집 상태</dt>
                <dd>{collectionLabel[repo.collect_status]}</dd>
              </div>
              <div>
                <dt>마지막 활동</dt>
                <dd>
                  {repo.last_activity_at ? (
                    <time dateTime={repo.last_activity_at}>{activityDateTime.format(new Date(repo.last_activity_at))}</time>
                  ) : (
                    '없음'
                  )}
                </dd>
              </div>
            </dl>
          </Stack>
        </li>
      ))}
    </ul>
  )
}

function RepoLinkForm({
  project,
  candidates,
  busy,
  linking,
  onLink,
}: {
  project: ProjectDetail
  candidates: RepoCandidates
  busy: boolean
  linking: boolean
  onLink: (repoId: number) => void
}) {
  const [selected, setSelected] = useState('')
  const repo = candidates.items.find((item) => String(item.repo_id) === selected)

  return (
    <Stack gap="md">
      <Text size="sm">GitHub App을 설치할 때 팀 저장소만 선택하세요. 전체 저장소를 선택할 필요는 없습니다.</Text>
      <Button component="a" href={candidates.install_url} target="_blank" rel="noreferrer" variant="default">
        GitHub App 설치
      </Button>
      <Text size="sm" c="dimmed">
        설치나 저장소 선택을 마쳤다면 GitHub로 다시 로그인해 연결 후보를 새로 받으세요.
      </Text>
      <Anchor size="sm" href={githubLoginUrl(`/projects/${project.id}/repos`)}>
        연결 후보 새로고침
      </Anchor>
      <Divider />
      {candidates.items.length === 0 ? (
        <Text size="sm" c="dimmed">연결할 수 있는 저장소가 없습니다.</Text>
      ) : (
        <>
          <NativeSelect
            label="연결할 저장소"
            value={selected}
            onChange={(event) => setSelected(event.currentTarget.value)}
            disabled={busy}
            data={[
              { value: '', label: '저장소 선택', disabled: true },
              ...candidates.items.map((item) => ({
                value: String(item.repo_id),
                label: `${item.full_name} (${item.is_private ? '비공개' : '공개'})`,
              })),
            ]}
          />
          {project.visibility === 'STUDENTS' && repo?.is_private && (
            <div className="public-notice" role="note" aria-label="공개 안내">
              <ul>
                {PUBLIC_NOTICE.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}
          <Group justify="flex-end">
            <Button disabled={!repo || busy} loading={linking} onClick={() => repo && onLink(repo.repo_id)}>
              저장소 연결
            </Button>
          </Group>
        </>
      )}
    </Stack>
  )
}

function RepoConnection({
  revision,
  ...formProps
}: Omit<ComponentProps<typeof RepoLinkForm>, 'candidates'> & { revision: number }) {
  const id = formProps.project.id
  const candidates = useApiData((signal) => projectsApi.repoCandidates(id, signal), `repo-candidates:${id}:${revision}`)

  return (
    <DataState data={candidates} onRetry={candidates.reload}>
      {(data) => <RepoLinkForm {...formProps} candidates={data} />}
    </DataState>
  )
}

function ProjectRepos({
  project,
  access,
  reloadProject,
}: {
  project: ProjectDetail
  access: ProjectAccess
  reloadProject: () => void
}) {
  const [revision, setRevision] = useState(0)
  const [unlinkTarget, setUnlinkTarget] = useState<LinkedRepo | null>(null)
  const [pending, setPending] = useState<'link' | 'unlink' | null>(null)
  const repos = useApiData((signal) => projectsApi.repos(project.id, signal), `repos:${project.id}:${revision}`)
  const canEdit = access.canManage && access.canEdit
  const canLink = canEdit && project.my_role === 'LEADER'

  async function changeRepo(action: 'link' | 'unlink', repoId: number) {
    if (pending) return
    setPending(action)
    try {
      if (action === 'link') await projectsApi.linkRepo(project.id, repoId)
      else await projectsApi.unlinkRepo(project.id, repoId)
      notifySuccess(action === 'link' ? '저장소를 연결했습니다.' : '저장소 연결을 해제했습니다.')
      setRevision((current) => current + 1)
    } catch (error) {
      const alreadyLinked = error instanceof ApiError && error.status === 409 && error.code === 'repo_already_linked'
      const forbidden = error instanceof ApiError && error.status === 403
      if (alreadyLinked) {
        notifyError('이미 프로젝트에 연결된 저장소입니다. 다른 저장소를 선택하세요.')
      } else if (forbidden && error.message === error.code) {
        notifyError(action === 'link' ? '이 저장소를 연결할 권한이 없습니다.' : '저장소 연결을 해제할 권한이 없습니다.')
      } else {
        notifyError(errorMessage(error))
      }

      if (alreadyLinked || forbidden) setRevision((current) => current + 1)
      if (error instanceof ApiError && error.code === 'project_archived') reloadProject()
    } finally {
      setPending(null)
      if (action === 'unlink') setUnlinkTarget(null)
    }
  }

  return (
    <div className="overview-grid">
      <section aria-labelledby="linked-repos-title">
        <Title order={2} id="linked-repos-title" mb="sm">
          연결된 저장소
        </Title>
        <DataState data={repos} onRetry={repos.reload}>
          {({ items }) => <RepoList items={items} onUnlink={canEdit ? setUnlinkTarget : undefined} busy={pending !== null} />}
        </DataState>
      </section>

      <aside className="panel panel-body" aria-labelledby="repo-guide-title">
        <Stack gap="md">
          <Title order={2} id="repo-guide-title">
            저장소 안내
          </Title>
          <Text size="sm">GitHub에서 App을 제거하거나 저장소 선택을 해제하면 수집이 멈춥니다.</Text>
          {canEdit && <Divider />}
          {canLink ? (
            <RepoConnection
              project={project}
              revision={revision}
              busy={pending !== null}
              linking={pending === 'link'}
              onLink={(repoId) => void changeRepo('link', repoId)}
            />
          ) : (
            canEdit && <Text size="sm" c="dimmed">GitHub App 설치와 저장소 연결은 팀장이 진행합니다.</Text>
          )}
        </Stack>
      </aside>

      {canEdit && (
        <ConfirmDialog
          opened={unlinkTarget !== null}
          title="저장소 연결을 해제할까요?"
          confirmLabel="연결 해제"
          loading={pending === 'unlink'}
          onConfirm={() => unlinkTarget && void changeRepo('unlink', unlinkTarget.repo_id)}
          onClose={() => {
            if (!pending) setUnlinkTarget(null)
          }}
        >
          <Text>{unlinkTarget?.full_name}의 연결을 해제하면 이후 활동이 프로젝트에 표시되지 않습니다.</Text>
        </ConfirmDialog>
      )}
    </div>
  )
}

export function ProjectReposPage() {
  return (
    <ProjectLayout tab="repos">
      {(project, access, reload) =>
        access.canViewAll ? (
          <ProjectRepos key={project.id} project={project} access={access} reloadProject={reload} />
        ) : (
          <ErrorPage kind="forbidden" />
        )
      }
    </ProjectLayout>
  )
}
