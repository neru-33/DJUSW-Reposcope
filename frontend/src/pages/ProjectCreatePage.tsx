import { Button, Group, Stack, Text, Title } from '@mantine/core'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { projectsApi, type ProjectSummary } from '../api/projects'
import { errorMessage } from '../components/errorMessage'
import { notifyError, notifySuccess } from '../components/notify'
import { ProjectCard } from '../components/project'
import { ProjectFields } from '../components/ProjectFields'
import {
  emptyProjectForm,
  projectFieldErrorsFrom,
  toProjectInput,
  validateProject,
  type ProjectField,
  type ProjectFieldErrors,
  type ProjectFormValues,
} from '../components/projectForm'

/** 오른쪽 칸의 목록 카드 미리보기에 넣을 값 */
function previewOf(values: ProjectFormValues): ProjectSummary {
  return {
    id: 0,
    name: values.name.trim() || '프로젝트 이름',
    team_name: values.team_name.trim() || null,
    description: values.description.trim() || '프로젝트를 한두 문장으로 소개하세요.',
    status: 'PLANNING',
    visibility: values.visibility,
    my_role: 'LEADER',
    leader_name: null,
    member_count: 1,
    last_activity_at: null,
    weekly_activity: [],
    archived: false,
  }
}

/** V-4 프로젝트 등록. 기준: docs/screen-flow.md 5장, docs/ui-guide.md 6장 입력 */
export function ProjectCreatePage() {
  const navigate = useNavigate()
  const [values, setValues] = useState<ProjectFormValues>(emptyProjectForm)
  const [errors, setErrors] = useState<ProjectFieldErrors>({})
  const [saving, setSaving] = useState(false)

  function change<K extends ProjectField>(field: K, value: ProjectFormValues[K]) {
    setValues((current) => ({ ...current, [field]: value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const found = validateProject(values)
    setErrors(found)
    if (Object.keys(found).length > 0) return

    setSaving(true)
    try {
      const created = await projectsApi.create(toProjectInput(values))
      notifySuccess('프로젝트를 등록했습니다.')
      navigate(`/projects/${created.id}`, { replace: true })
    } catch (error) {
      setSaving(false)
      const fieldErrors = projectFieldErrorsFrom(error)
      if (fieldErrors) setErrors(fieldErrors)
      else notifyError(errorMessage(error))
    }
  }

  return (
    <Stack gap="lg">
      <Title order={1}>프로젝트 등록</Title>

      <div className="form-layout">
        <form className="panel panel-body" onSubmit={(event) => void submit(event)} noValidate>
          <Stack gap="lg">
            <ProjectFields values={values} errors={errors} onChange={change} />
            <Group justify="flex-end" gap="sm">
              <Button component={Link} to="/projects" variant="default">
                취소
              </Button>
              <Button type="submit" loading={saving}>
                프로젝트 등록
              </Button>
            </Group>
          </Stack>
        </form>

        <aside className="form-aside" aria-labelledby="preview-title">
          <Text fw={600} mb={10} id="preview-title">
            목록에 보이는 모습
          </Text>
          <div aria-hidden="true">
            <ProjectCard project={previewOf(values)} />
          </div>
          <Stack gap={8} mt="lg">
            <Text size="sm" c="dimmed">
              등록하면 진행 단계는 기획에서 시작하고, 등록한 사람이 팀장이 됩니다.
            </Text>
            <Text size="sm" c="dimmed">
              저장소를 연결하면 첫 저장소가 대표 저장소가 되고, 개요에 그 저장소의 README가 보입니다.
            </Text>
          </Stack>
        </aside>
      </div>
    </Stack>
  )
}
