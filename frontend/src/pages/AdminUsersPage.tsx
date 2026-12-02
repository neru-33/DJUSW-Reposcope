import { Alert, Badge, Button, Group, Modal, Pagination, Stack, Table, Text, TextInput } from '@mantine/core'
import { useState, type FormEvent, type ReactNode } from 'react'
import { ApiError } from '../api/client'
import { useApiData } from '../api/useApiData'
import { usersApi, type StudentAccount, type StudentAccountChanges } from '../api/users'
import { roleLabels } from '../auth/access'
import { DataState } from '../components/DataState'
import { errorMessage } from '../components/errorMessage'
import { notifyError, notifySuccess } from '../components/notify'
import { PageHeader } from '../components/project'
import { ConfirmDialog, EmptyState } from '../components/states'

type Field = keyof StudentAccountChanges
const STUDENT_ID = /^[0-9]{8}$/

function EditUserDialog({ user, onClose, onSaved }: {
  user: StudentAccount
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState(user.name ?? '')
  const [studentId, setStudentId] = useState(user.student_id ?? '')
  const [errors, setErrors] = useState<StudentAccountChanges>({})
  const [saveError, setSaveError] = useState('')
  const [saving, setSaving] = useState(false)
  const changes: StudentAccountChanges = {}
  if (name.trim() !== (user.name ?? '').trim()) changes.name = name.trim()
  if (studentId !== (user.student_id ?? '')) changes.student_id = studentId

  function clearError(field: Field) {
    setErrors((current) => ({ ...current, [field]: undefined }))
    setSaveError('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || Object.keys(changes).length === 0) return

    const invalid: StudentAccountChanges = {}
    if (changes.name === '') invalid.name = '이름을 입력하세요.'
    if (changes.student_id !== undefined && !STUDENT_ID.test(changes.student_id)) {
      invalid.student_id = '학번 8자리를 숫자로 입력하세요.'
    }
    setErrors(invalid)
    setSaveError('')
    if (Object.keys(invalid).length > 0) return

    setSaving(true)
    try {
      await usersApi.update(user.id, changes)
      onSaved()
    } catch (error) {
      if (error instanceof ApiError && error.code === 'duplicate_student_id') {
        setErrors({ student_id: '이미 등록된 학번입니다. 학번을 다시 확인하세요.' })
      } else if (error instanceof ApiError && (error.fields?.name || error.fields?.student_id)) {
        setErrors({ name: error.fields.name, student_id: error.fields.student_id })
      } else {
        setSaveError(errorMessage(error))
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal opened onClose={() => { if (!saving) onClose() }} title="사용자 정보 수정" centered radius="lg" shadow="md"
      styles={{ title: { fontSize: 16, fontWeight: 700 } }}
    >
      <form onSubmit={(event) => void submit(event)} noValidate>
        <Stack gap="md">
          <Text size="sm" c="dimmed">{user.login}</Text>
          <TextInput
            label="이름"
            value={name}
            disabled={saving}
            onChange={(event) => {
              setName(event.currentTarget.value)
              clearError('name')
            }}
            error={errors.name}
          />
          <TextInput
            label="학번"
            inputMode="numeric"
            autoComplete="off"
            value={studentId}
            disabled={saving}
            onChange={(event) => {
              setStudentId(event.currentTarget.value.replace(/[^0-9]/g, '').slice(0, 8))
              clearError('student_id')
            }}
            error={errors.student_id}
          />
          {saveError && <Alert role="alert" color="danger">{saveError}</Alert>}
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={onClose} disabled={saving}>취소</Button>
            <Button type="submit" loading={saving} disabled={Object.keys(changes).length === 0}>저장</Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

function UserCell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Table.Td role="cell">
      <span aria-hidden="true" className="admin-users-label">{label}</span>
      {children}
    </Table.Td>
  )
}

/** V-16 사용자 관리. 기준: docs/screen-flow.md 5장 운영자, docs/api-spec.md 11장 */
export function AdminUsersPage() {
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<StudentAccount | null>(null)
  const [disabling, setDisabling] = useState<StudentAccount | null>(null)
  const [disableError, setDisableError] = useState('')
  const [pendingId, setPendingId] = useState<number | null>(null)
  const list = useApiData((signal) => usersApi.list(page, signal), `admin-users:${page}`)

  async function changeDisabled(user: StudentAccount) {
    if (pendingId !== null) return
    setPendingId(user.id)
    setDisableError('')
    try {
      if (user.disabled) {
        await usersApi.enable(user.id)
        notifySuccess('사용자 비활성화를 해제했습니다.')
      } else {
        await usersApi.disable(user.id)
        setDisabling(null)
        notifySuccess('사용자를 비활성화했습니다.')
      }
      list.reload()
    } catch (error) {
      if (user.disabled) notifyError(errorMessage(error))
      else setDisableError(errorMessage(error))
    } finally {
      setPendingId(null)
    }
  }

  return (
    <>
      <PageHeader title="사용자 관리" />
      <DataState data={list} onRetry={list.reload}>
        {({ items, total, size }) => items.length === 0 ? (
          <EmptyState message="등록된 사용자 계정이 없습니다." />
        ) : (
          <>
            <div className="panel">
              <Table className="admin-users-table" role="table" aria-label="사용자 목록" verticalSpacing="sm">
                <Table.Thead role="rowgroup">
                  <Table.Tr role="row">
                    {['이름', '학번', '학과', 'GitHub 로그인 이름', '직위', '상태', '관리'].map((label) => (
                      <Table.Th key={label} role="columnheader" scope="col">{label}</Table.Th>
                    ))}
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody role="rowgroup">
                  {items.map((user) => (
                    <Table.Tr key={user.id} role="row">
                      <UserCell label="이름"><strong>{user.name ?? '없음'}</strong></UserCell>
                      <UserCell label="학번">{user.student_id ?? '없음'}</UserCell>
                      <UserCell label="학과">{user.department ?? '없음'}</UserCell>
                      <UserCell label="GitHub 로그인 이름">{user.login}</UserCell>
                      <UserCell label="직위"><Badge color="gray">{roleLabels[user.role]}</Badge></UserCell>
                      <UserCell label="상태">
                        <Badge color={user.disabled ? 'danger' : 'done'}>{user.disabled ? '비활성' : '활성'}</Badge>
                      </UserCell>
                      <Table.Td role="cell" className="admin-user-actions">
                        <Group gap="xs">
                          <Button size="xs" variant="default" disabled={pendingId !== null} onClick={() => setEditing(user)}>
                            수정
                          </Button>
                          {user.disabled ? (
                            <Button
                              size="xs"
                              variant="default"
                              disabled={pendingId !== null}
                              loading={pendingId === user.id}
                              onClick={() => void changeDisabled(user)}
                            >
                              비활성화 해제
                            </Button>
                          ) : (
                            <Button
                              size="xs"
                              variant="light"
                              color="danger"
                              disabled={pendingId !== null}
                              onClick={() => {
                                setDisableError('')
                                setDisabling(user)
                              }}
                            >
                              비활성화
                            </Button>
                          )}
                        </Group>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </div>
            <Group justify="space-between" mt={16}>
              <Text size="sm" c="dimmed">전체 {total}명</Text>
              {total > size && (
                <Pagination total={Math.ceil(total / size)} value={page} onChange={setPage} size="sm" disabled={pendingId !== null} />
              )}
            </Group>
          </>
        )}
      </DataState>
      {editing && (
        <EditUserDialog
          user={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            list.reload()
            notifySuccess('사용자 정보를 저장했습니다.')
          }}
        />
      )}
      <ConfirmDialog
        opened={disabling !== null}
        title="사용자 비활성화"
        confirmLabel="비활성화"
        loading={pendingId !== null}
        onClose={() => { if (pendingId === null) setDisabling(null) }}
        onConfirm={() => { if (disabling) void changeDisabled(disabling) }}
      >
        <Text style={{ wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
          ‘{disabling?.name ?? disabling?.login}’ 계정을 비활성화하면 로그인이 차단되고 현재 세션이 종료됩니다.
        </Text>
        {disableError && <Alert role="alert" color="danger" mt="sm">{disableError}</Alert>}
      </ConfirmDialog>
    </>
  )
}
