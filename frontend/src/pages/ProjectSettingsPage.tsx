import { Anchor, Button, Divider, Group, Select, Stack, Text, Title } from '@mantine/core'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../api/client'
import { projectsApi, type ProjectDetail, type ProjectInput } from '../api/projects'
import { errorMessage } from '../components/errorMessage'
import { notifyError, notifySuccess } from '../components/notify'
import { ProjectFields } from '../components/ProjectFields'
import {
  projectFieldErrorsFrom,
  toProjectInput,
  validateProject,
  type ProjectField,
  type ProjectFieldErrors,
  type ProjectFormValues,
} from '../components/projectForm'
import { ConfirmDialog } from '../components/states'
import { ErrorPage } from './ErrorPage'
import type { ProjectAccess } from './projectAccess'
import { ProjectLayout } from './ProjectLayout'

function formValues(project: ProjectDetail): ProjectFormValues {
  return {
    name: project.name,
    team_name: project.team_name ?? '',
    description: project.description ?? '',
    starts_on: project.starts_on,
    ends_on: project.ends_on,
    visibility: project.visibility,
  }
}

/** 바뀐 필드만 보낸다. 기준: docs/api-spec.md 5장 PATCH */
function changedFields(before: ProjectInput, after: ProjectInput): Partial<ProjectInput> {
  const changes: Partial<ProjectInput> = {}
  for (const key of Object.keys(after) as (keyof ProjectInput)[]) {
    if (before[key] !== after[key]) Object.assign(changes, { [key]: after[key] })
  }
  return changes
}

function primaryRepoId(project: ProjectDetail): string | null {
  const primary = project.repos.find((r) => r.is_primary)
  return primary ? String(primary.repo_id) : null
}

function SettingsForm({ project, access, reload }: { project: ProjectDetail; access: ProjectAccess; reload: () => void }) {
  const [values, setValues] = useState(() => formValues(project))
  const [primary, setPrimary] = useState(() => primaryRepoId(project))
  const [errors, setErrors] = useState<ProjectFieldErrors>({})
  const [saving, setSaving] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const readOnly = !access.canEdit

  function change<K extends ProjectField>(field: K, value: ProjectFormValues[K]) {
    setValues((current) => ({ ...current, [field]: value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    const found = validateProject(values)
    setErrors(found)
    if (Object.keys(found).length > 0) return

    const changes = changedFields(toProjectInput(formValues(project)), toProjectInput(values))
    const primaryChanged = primary !== null && primary !== primaryRepoId(project)
    if (Object.keys(changes).length === 0 && !primaryChanged) {
      notifySuccess('바뀐 내용이 없습니다.')
      return
    }

    setSaving(true)
    try {
      if (Object.keys(changes).length > 0) await projectsApi.update(project.id, changes)
      if (primaryChanged) await projectsApi.setPrimaryRepo(project.id, Number(primary))
    } catch (error) {
      setSaving(false)
      const fieldErrors = projectFieldErrorsFrom(error)
      if (fieldErrors) {
        setErrors(fieldErrors)
        return
      }
      notifyError(errorMessage(error))
      if (error instanceof ApiError && error.code === 'project_archived') reload()
      return
    }
    setSaving(false)
    notifySuccess('저장했습니다.')
    reload()
  }

  async function archive() {
    setArchiving(true)
    try {
      await projectsApi.archive(project.id)
    } catch (error) {
      setArchiving(false)
      setArchiveOpen(false)
      notifyError(errorMessage(error))
      return
    }
    setArchiving(false)
    setArchiveOpen(false)
    notifySuccess('프로젝트를 보관했습니다.')
    reload()
  }

  const repoOptions = project.repos.map((r) => ({ value: String(r.repo_id), label: r.full_name }))

  return (
    <div className="form-layout">
      <form className="panel panel-body" onSubmit={(event) => void save(event)} noValidate>
        <Stack gap="lg">
          <ProjectFields values={values} errors={errors} onChange={change} disabled={readOnly} />

          <Divider color="var(--mantine-color-default-border)" />

          <div>
            <Title order={2}>대표 저장소</Title>
            <Text size="sm" c="dimmed" mt={4}>
              개요에 이 저장소의 README를 표시합니다.
            </Text>
          </div>
          {repoOptions.length === 0 ? (
            <Text size="sm" c="dimmed">
              연결한 저장소가 없습니다.{' '}
              {!readOnly && (
                <Anchor component={Link} to={`/projects/${project.id}/repos`} size="sm">
                  저장소 연결
                </Anchor>
              )}
            </Text>
          ) : (
            <Select
              label="저장소"
              data={repoOptions}
              value={primary}
              onChange={setPrimary}
              allowDeselect={false}
              disabled={readOnly}
            />
          )}

          {!readOnly && (
            <Group justify="flex-end">
              <Button type="submit" loading={saving}>
                저장
              </Button>
            </Group>
          )}
        </Stack>
      </form>

      {!readOnly && (
        <aside className="panel panel-body" aria-labelledby="archive-title">
          <Title order={2} id="archive-title">
            프로젝트 보관
          </Title>
          <Text size="sm" mt={8}>
            보관하면 내 프로젝트의 보관 목록으로 옮겨지고 둘러보기에서 빠집니다. 보관한 프로젝트는 읽기 전용이 되어 다시
            수정할 수 없습니다.
          </Text>
          <Button color="danger" variant="outline" mt="lg" onClick={() => setArchiveOpen(true)}>
            프로젝트 보관
          </Button>
          <ConfirmDialog
            opened={archiveOpen}
            title="프로젝트를 보관할까요?"
            confirmLabel="프로젝트 보관"
            loading={archiving}
            onConfirm={() => void archive()}
            onClose={() => setArchiveOpen(false)}
          >
            <Text>보관하면 다시 수정할 수 없고, 팀원도 내용을 볼 수만 있습니다.</Text>
          </ConfirmDialog>
        </aside>
      )}
    </div>
  )
}

/** V-12 프로젝트 설정. 팀장과 운영자만 들어온다. 기준: docs/screen-flow.md 5장 프로젝트 안 */
export function ProjectSettingsPage() {
  return (
    <ProjectLayout tab="settings">
      {(project, access, reload) =>
        access.canManage ? (
          // 저장 뒤 다시 불러온 값으로 폼을 새로 채운다.
          <SettingsForm key={`${project.id}:${JSON.stringify(project)}`} project={project} access={access} reload={reload} />
        ) : (
          <ErrorPage kind="forbidden" />
        )
      }
    </ProjectLayout>
  )
}
