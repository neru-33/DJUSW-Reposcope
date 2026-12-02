import { Alert, Anchor, Badge, Button, Group, Modal, Pagination, Select, Stack, Text, TextInput, Title } from '@mantine/core'
import { useState, type FormEvent } from 'react'
import { ApiError } from '../api/client'
import { projectsApi, type Deliverable, type DeliverableInput, type ProjectDetail } from '../api/projects'
import { useApiData } from '../api/useApiData'
import { DataState } from '../components/DataState'
import { errorMessage } from '../components/errorMessage'
import { notifySuccess } from '../components/notify'
import { deliverableKinds, formatDate } from '../components/projectFormat'
import { ConfirmDialog, EmptyState } from '../components/states'
import { ErrorPage } from './ErrorPage'
import { ProjectLayout } from './ProjectLayout'

type Field = keyof DeliverableInput
type FieldErrors = Partial<Record<Field, string>>

const urlError = 'https://로 시작하는 올바른 주소를 입력하세요.'
const kindOptions = Object.entries(deliverableKinds).map(([value, label]) => ({ value, label }))

function isHttpsUrl(value: string): boolean {
  if (!/^https:\/\/[^/?#@]+(?:[/?#]|$)/.test(value) || /[\s\\]/.test(value)) return false
  try {
    return new URL(value).hostname !== ''
  } catch {
    return false
  }
}

function DeliverableForm({
  projectId,
  item,
  onClose,
  onSaved,
}: {
  projectId: number
  item: Deliverable | null
  onClose: () => void
  onSaved: () => void
}) {
  const [kind, setKind] = useState(item?.kind ?? null)
  const [title, setTitle] = useState(item?.title ?? '')
  const [url, setUrl] = useState(item?.url ?? '')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [submitError, setSubmitError] = useState('')
  const [saving, setSaving] = useState(false)
  const action = item ? '결과물 수정' : '결과물 등록'

  function clearError(field: Field) {
    setErrors((current) => ({ ...current, [field]: undefined }))
    setSubmitError('')
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving) return

    const cleanTitle = title.trim()
    const cleanUrl = url.trim()
    const invalid: FieldErrors = {}
    if (!kind) invalid.kind = '결과물 종류를 선택하세요.'
    if (!cleanTitle || Array.from(cleanTitle).length > 100) invalid.title = '제목을 1~100자로 입력하세요.'
    if (!isHttpsUrl(cleanUrl)) invalid.url = urlError
    setErrors(invalid)
    setSubmitError('')
    if (!kind || Object.keys(invalid).length) return

    const input = { kind, title: cleanTitle, url: cleanUrl }
    setSaving(true)
    try {
      if (item) {
        const changes: Partial<DeliverableInput> = {}
        if (input.kind !== item.kind) changes.kind = input.kind
        if (title !== item.title && input.title !== item.title) changes.title = input.title
        if (url !== item.url && input.url !== item.url) changes.url = input.url
        if (!Object.keys(changes).length) {
          onClose()
          return
        }
        await projectsApi.updateDeliverable(projectId, item.id, changes)
      } else {
        await projectsApi.createDeliverable(projectId, input)
      }
      notifySuccess(item ? '결과물을 수정했습니다.' : '결과물을 등록했습니다.')
      onSaved()
    } catch (error) {
      if (error instanceof ApiError && error.fields) setErrors(error.fields)
      else setSubmitError(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal opened onClose={() => { if (!saving) onClose() }} title={action} closeButtonProps={{ 'aria-label': '닫기' }} centered>
      <form noValidate onSubmit={(event) => void submit(event)}>
        <Stack>
          <Select
            label="종류"
            placeholder="종류를 선택하세요"
            data={kindOptions}
            value={kind}
            onChange={(value) => {
              setKind(value as DeliverableInput['kind'] | null)
              clearError('kind')
            }}
            error={errors.kind}
            required
            disabled={saving}
          />
          <TextInput
            label="제목"
            value={title}
            onChange={(event) => {
              setTitle(event.currentTarget.value)
              clearError('title')
            }}
            error={errors.title}
            required
            disabled={saving}
          />
          <TextInput
            label="링크"
            type="url"
            placeholder="https://"
            value={url}
            onChange={(event) => {
              setUrl(event.currentTarget.value)
              clearError('url')
            }}
            error={errors.url}
            required
            disabled={saving}
          />
          {submitError && <Alert color="danger" role="alert">{submitError}</Alert>}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose} disabled={saving}>취소</Button>
            <Button type="submit" loading={saving}>{item ? '변경 저장' : action}</Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

function Deliverables({ project, canCreate }: { project: ProjectDetail; canCreate: boolean }) {
  const [page, setPage] = useState<number | 'last'>(1)
  const [form, setForm] = useState<{ item: Deliverable | null } | null>(null)
  const [deleting, setDeleting] = useState<Deliverable | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [removing, setRemoving] = useState(false)
  const list = useApiData(
    (signal) => page === 'last'
      ? projectsApi.lastDeliverables(project.id, signal)
      : projectsApi.deliverables(project.id, page, signal),
    `deliverables:${project.id}:${page}`,
  )

  async function remove() {
    if (!deleting || removing) return
    setRemoving(true)
    setDeleteError('')
    try {
      await projectsApi.deleteDeliverable(project.id, deleting.id)
      setDeleting(null)
      notifySuccess('결과물을 삭제했습니다.')
      if (typeof page === 'number' && page > 1 && list.data?.items.length === 1) setPage(page - 1)
      else list.reload()
    } catch (error) {
      setDeleteError(errorMessage(error))
    } finally {
      setRemoving(false)
    }
  }

  return (
    <Stack gap="lg">
      <Group justify="space-between">
        <Title order={2}>결과물</Title>
        {canCreate && <Button onClick={() => setForm({ item: null })}>결과물 등록</Button>}
      </Group>
      <DataState data={list} onRetry={list.reload}>
        {({ items, page: currentPage, size, total }) => (
          <>
            {items.length === 0 ? (
              <EmptyState message={canCreate && total === 0
                ? '등록한 결과물이 없습니다. 결과물 등록 버튼으로 링크를 추가하세요.'
                : total > 0 ? '이 페이지에 표시할 결과물이 없습니다.' : '등록한 결과물이 없습니다.'} />
            ) : (
              <Stack component="ul" aria-label="결과물 목록" gap="sm" m={0} p={0} style={{ listStyle: 'none' }}>
                {items.map((item) => (
                  <li className="panel panel-body" key={item.id}>
                    <Group justify="space-between" align="flex-start" gap="md">
                      <Stack gap={6} style={{ flex: '1 1 240px', minWidth: 0 }}>
                        <Group gap="xs">
                          <Badge color="gray">{deliverableKinds[item.kind] ?? item.kind}</Badge>
                          <Title order={3} style={{ overflowWrap: 'anywhere', minWidth: 0 }}>{item.title}</Title>
                        </Group>
                        <Text size="sm" c="dimmed" style={{ overflowWrap: 'anywhere' }}>
                          등록자 {item.created_by_name ?? '알 수 없음'} · 등록일 {formatDate(item.created_at)}
                        </Text>
                        <Anchor href={item.url} target="_blank" rel="noreferrer" size="sm" style={{ overflowWrap: 'anywhere' }}>
                          {item.url}
                        </Anchor>
                      </Stack>
                      {!project.archived && item.can_edit && (
                        <Group gap="xs" wrap="nowrap">
                          <Button variant="default" size="compact-sm" aria-label={`${item.title} 수정`} onClick={() => setForm({ item })}>
                            수정
                          </Button>
                          <Button color="danger" variant="subtle" size="compact-sm" aria-label={`${item.title} 삭제`} onClick={() => {
                            setDeleteError('')
                            setDeleting(item)
                          }}>
                            삭제
                          </Button>
                        </Group>
                      )}
                    </Group>
                  </li>
                ))}
              </Stack>
            )}
            {total > 0 && (
              <Group justify="space-between">
                <Text size="sm" c="dimmed">전체 {total}개</Text>
                {total > size && <Pagination total={Math.ceil(total / size)} value={currentPage} onChange={setPage} />}
              </Group>
            )}
          </>
        )}
      </DataState>
      {form && (
        <DeliverableForm
          projectId={project.id}
          item={form.item}
          onClose={() => setForm(null)}
          onSaved={() => {
            if (form.item || page === 'last') list.reload()
            else setPage('last')
            setForm(null)
          }}
        />
      )}
      <ConfirmDialog
        opened={deleting !== null}
        title="결과물 삭제"
        confirmLabel="결과물 삭제"
        loading={removing}
        onConfirm={() => void remove()}
        onClose={() => { if (!removing) setDeleting(null) }}
      >
        <Text style={{ overflowWrap: 'anywhere' }}>‘{deleting?.title}’ 링크를 프로젝트 결과물에서 삭제합니다.</Text>
        {deleteError && <Alert color="danger" role="alert" mt="sm">{deleteError}</Alert>}
      </ConfirmDialog>
    </Stack>
  )
}

/** V-10. 기준: docs/screen-flow.md 5장, docs/ui-guide.md 6장 목록·상세, docs/api-spec.md 7장 */
export function ProjectDeliverablesPage() {
  return (
    <ProjectLayout tab="deliverables">
      {(project, access) => access.canViewAll ? (
        <Deliverables
          key={project.id}
          project={project}
          canCreate={!project.archived && (project.my_role !== null || access.canManage)}
        />
      ) : (
        <ErrorPage kind="forbidden" />
      )}
    </ProjectLayout>
  )
}
