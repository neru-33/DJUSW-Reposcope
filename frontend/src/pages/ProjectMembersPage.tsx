import { Alert, Badge, Button, Group, Pagination, Stack, Table, Text, TextInput, Title } from '@mantine/core'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { projectsApi, type ProjectDetail, type ProjectInvite, type TeamMember } from '../api/projects'
import { useApiData } from '../api/useApiData'
import { useAuth } from '../auth/context'
import { DataState } from '../components/DataState'
import { errorMessage } from '../components/errorMessage'
import { notifyError, notifySuccess } from '../components/notify'
import { GitHubAvatar } from '../components/project'
import { roleLabel } from '../components/projectFormat'
import { ConfirmDialog, EmptyState } from '../components/states'
import { ErrorPage } from './ErrorPage'
import { ProjectLayout } from './ProjectLayout'

const inviteExpiry = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })

function Members({
  project,
  canManage,
  reloadProject,
}: {
  project: ProjectDetail
  canManage: boolean
  reloadProject: () => void
}) {
  const { state } = useAuth()
  const navigate = useNavigate()
  const [page, setPage] = useState(1)
  const [invite, setInvite] = useState<ProjectInvite | null>(null)
  const [removing, setRemoving] = useState<TeamMember | null>(null)
  const [removeError, setRemoveError] = useState('')
  const [pending, setPending] = useState<'invite' | 'role' | 'remove' | null>(null)
  const list = useApiData((signal) => projectsApi.members(project.id, page, signal), `members:${project.id}:${page}`)
  const ownId = state.me?.user.id

  async function issueInvite() {
    if (pending) return
    setPending('invite')
    try {
      setInvite(await projectsApi.issueInvite(project.id))
      notifySuccess('초대 코드를 발급했습니다.')
    } catch (error) {
      notifyError(errorMessage(error))
    } finally {
      setPending(null)
    }
  }

  async function changeRole(member: TeamMember) {
    if (pending) return
    const role = member.role === 'LEADER' ? 'MEMBER' : 'LEADER'
    setPending('role')
    try {
      await projectsApi.changeMemberRole(project.id, member.user_id, role)
      notifySuccess('팀원 역할을 변경했습니다.')
      if (member.user_id === ownId) reloadProject()
      else list.reload()
    } catch (error) {
      notifyError(errorMessage(error))
    } finally {
      setPending(null)
    }
  }

  async function removeMember() {
    if (!removing || pending) return
    setPending('remove')
    setRemoveError('')
    try {
      await projectsApi.removeMember(project.id, removing.user_id)
      setInvite(null)
      setRemoving(null)
      notifySuccess('팀원을 제외했습니다.')
      if (removing.user_id === ownId) {
        navigate('/projects', { replace: true })
      } else if (page > 1 && list.data?.items.length === 1) {
        setPage(page - 1)
      } else {
        list.reload()
      }
    } catch (error) {
      setRemoveError(errorMessage(error))
    } finally {
      setPending(null)
    }
  }

  return (
    <Stack gap="lg">
      <Group justify="space-between">
        <Title order={2}>팀원</Title>
        {canManage && (
          <Button loading={pending === 'invite'} disabled={pending !== null} onClick={() => void issueInvite()}>
            초대 코드 발급
          </Button>
        )}
      </Group>

      <div className={canManage ? 'overview-grid' : undefined}>
        <DataState data={list} onRetry={list.reload}>
          {({ items, size, total }) => (
            items.length === 0 ? (
              <EmptyState message="표시할 팀원이 없습니다. 새 팀원은 팀장이 발급한 초대 코드로 참여할 수 있습니다." />
            ) : (
              <div className="panel panel-body">
                <Table.ScrollContainer minWidth={canManage ? 640 : 460}>
                  <Table aria-label="팀원 목록">
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th>이름</Table.Th>
                        <Table.Th>학번</Table.Th>
                        <Table.Th>GitHub 로그인 이름</Table.Th>
                        <Table.Th>역할</Table.Th>
                        {canManage && <Table.Th>관리</Table.Th>}
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {items.map((member) => {
                        const githubId = project.members.find((entry) => entry.user_id === member.user_id)?.github_id ?? null
                        const nextRole = member.role === 'LEADER' ? '팀원으로 변경' : '팀장으로 변경'
                        return (
                          <Table.Tr key={member.user_id}>
                            <Table.Td>
                              <Group gap="xs" wrap="nowrap">
                                <GitHubAvatar name={member.name} githubId={githubId} />
                                {member.name}
                              </Group>
                            </Table.Td>
                            <Table.Td>{member.student_id}</Table.Td>
                            <Table.Td>{member.login}</Table.Td>
                            <Table.Td><Badge color={member.role === 'LEADER' ? 'brand' : 'gray'}>{roleLabel[member.role]}</Badge></Table.Td>
                            {canManage && (
                              <Table.Td>
                                <Group gap="xs" wrap="nowrap">
                                  <Button
                                    variant="default"
                                    size="compact-sm"
                                    aria-label={`${member.name} 역할을 ${nextRole}`}
                                    disabled={pending !== null}
                                    onClick={() => void changeRole(member)}
                                  >
                                    {nextRole}
                                  </Button>
                                  <Button
                                    color="danger"
                                    variant="subtle"
                                    size="compact-sm"
                                    aria-label={`${member.name} 팀원 제외`}
                                    disabled={pending !== null}
                                    onClick={() => {
                                      setRemoveError('')
                                      setRemoving(member)
                                    }}
                                  >
                                    제외
                                  </Button>
                                </Group>
                              </Table.Td>
                            )}
                          </Table.Tr>
                        )
                      })}
                    </Table.Tbody>
                  </Table>
                </Table.ScrollContainer>
                <Group justify="space-between" mt="md">
                  <Text size="sm" c="dimmed">전체 {total}명</Text>
                  {total > size && (
                    <Pagination total={Math.ceil(total / size)} value={page} onChange={setPage} disabled={pending !== null} />
                  )}
                </Group>
              </div>
            )
          )}
        </DataState>

        {canManage && (
          <aside className="panel panel-body" aria-labelledby="project-invite-title">
            <Stack gap="sm">
              <Title order={3} id="project-invite-title">초대 코드</Title>
              <Text size="sm" c="dimmed">
                발급한 코드는 7일 동안 유효합니다. 새 코드를 발급하면 이전 코드는 무효가 됩니다.
              </Text>
              {invite && (
                <TextInput
                  label="발급된 초대 코드"
                  description={`${inviteExpiry.format(new Date(invite.expires_at))} 만료. 이 화면에서 복사해 팀원에게 전달하세요.`}
                  value={invite.code}
                  readOnly
                />
              )}
            </Stack>
          </aside>
        )}
      </div>

      {canManage && (
        <ConfirmDialog
          opened={removing !== null}
          title="팀원 제외"
          confirmLabel="팀원 제외"
          loading={pending === 'remove'}
          onConfirm={() => void removeMember()}
          onClose={() => {
            if (pending !== 'remove') setRemoving(null)
          }}
        >
          <Text>
            {removing?.name} 님이 팀원 목록에서 제외됩니다. 활동 기록은 유지되고 기존 초대 코드는 무효가 됩니다.
          </Text>
          {removeError && <Alert color="danger" role="alert" mt="sm">{removeError}</Alert>}
        </ConfirmDialog>
      )}
    </Stack>
  )
}

/** V-9. 기준: docs/screen-flow.md 5장, docs/ui-guide.md 6장 목록·상세, docs/api-spec.md 6장 */
export function ProjectMembersPage() {
  return (
    <ProjectLayout tab="members">
      {(project, access, reload) =>
        access.canViewAll ? (
          <Members
            key={project.id}
            project={project}
            canManage={access.canEdit && project.my_role === 'LEADER'}
            reloadProject={reload}
          />
        ) : (
          <ErrorPage kind="forbidden" />
        )
      }
    </ProjectLayout>
  )
}
