import { Alert, Button, Group, Modal, Pagination, Radio, Stack, Text, Textarea, Title } from '@mantine/core'
import { useState } from 'react'
import { projectsApi, type ProjectDetail, type ProjectStatus } from '../api/projects'
import { useApiData } from '../api/useApiData'
import { DataState } from './DataState'
import { errorMessage } from './errorMessage'
import { notifySuccess } from './notify'
import { formatDate, phaseOf, phases } from './projectFormat'

const MEMO_MAX = 500
const modalTitle = { title: { fontSize: 16, fontWeight: 700 } }

function ChangeForm({ project, onDone, onCancel }: { project: ProjectDetail; onDone: () => void; onCancel: () => void }) {
  const [status, setStatus] = useState<ProjectStatus | null>(null)
  const [memo, setMemo] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function submit() {
    if (!status || pending) return
    setPending(true)
    setError('')
    try {
      await projectsApi.changeStatus(project.id, status, memo)
      notifySuccess('진행 상태를 변경했습니다.')
      onDone()
    } catch (e) {
      setError(errorMessage(e))
      setPending(false)
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <Stack gap="md">
        <Radio.Group
          label="새 진행 상태"
          description={`지금 상태: ${phaseOf(project.status).label}`}
          value={status}
          onChange={(value) => setStatus(value as ProjectStatus)}
        >
          <Group mt="xs">
            {phases.map((p) => (
              <Radio key={p.value} value={p.value} label={p.label} disabled={p.value === project.status} />
            ))}
          </Group>
        </Radio.Group>
        <Textarea
          label="메모"
          description={`선택, ${MEMO_MAX}자까지`}
          value={memo}
          onChange={(event) => setMemo(event.currentTarget.value)}
          maxLength={MEMO_MAX}
          autosize
          minRows={2}
        />
        {error && (
          <Alert color="danger" role="alert">
            {error}
          </Alert>
        )}
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onCancel} disabled={pending}>
            취소
          </Button>
          <Button type="submit" loading={pending} disabled={!status}>
            변경
          </Button>
        </Group>
      </Stack>
    </form>
  )
}

function History({ projectId }: { projectId: number }) {
  const [page, setPage] = useState(1)
  const list = useApiData(
    (signal) => projectsApi.statusHistory(projectId, page, signal),
    `status-history:${projectId}:${page}`,
  )
  return (
    <DataState data={list} onRetry={list.reload}>
      {({ items, size, total }) =>
        items.length === 0 ? (
          <Text c="dimmed">상태 변경 이력이 없습니다.</Text>
        ) : (
          <Stack gap="md">
            {items.map((change) => (
              <div key={change.id}>
                <Text fw={600}>
                  {change.from_status
                    ? `${phaseOf(change.from_status).label} → ${phaseOf(change.to_status).label}`
                    : `${phaseOf(change.to_status).label}(등록)`}
                </Text>
                <Text size="xs" c="dimmed">
                  {change.changed_by_name ?? '알 수 없음'}, {formatDate(change.changed_at)}
                </Text>
                {change.memo && (
                  <Text size="sm" style={{ whiteSpace: 'pre-line' }}>
                    {change.memo}
                  </Text>
                )}
              </div>
            ))}
            {total > size && <Pagination total={Math.ceil(total / size)} value={page} onChange={setPage} />}
          </Stack>
        )
      }
    </DataState>
  )
}

/** V-6의 진행 상태 변경과 이력 보기. 기준: docs/feature-spec.md R-5 */
export function ProjectStatusPanel({
  project,
  canEdit,
  onChanged,
}: {
  project: ProjectDetail
  canEdit: boolean
  onChanged: () => void
}) {
  const [opened, setOpened] = useState<'change' | 'history' | null>(null)
  const close = () => setOpened(null)
  return (
    <section className="panel panel-body" aria-labelledby="project-status">
      <Title order={3} id="project-status" mb={12}>
        진행 상태
      </Title>
      <Group gap="sm">
        {canEdit && <Button onClick={() => setOpened('change')}>상태 변경</Button>}
        <Button variant="default" onClick={() => setOpened('history')}>
          상태 이력 보기
        </Button>
      </Group>
      <Modal opened={opened === 'change'} onClose={close} title="진행 상태 변경" styles={modalTitle} centered>
        <ChangeForm
          project={project}
          onCancel={close}
          onDone={() => {
            close()
            onChanged()
          }}
        />
      </Modal>
      <Modal opened={opened === 'history'} onClose={close} title="상태 이력" styles={modalTitle} centered>
        <History projectId={project.id} />
      </Modal>
    </section>
  )
}
