import { Alert, Button, Group, Stack, Text, TextInput, Title } from '@mantine/core'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { ApiError } from '../api/client'
import { projectsApi } from '../api/projects'
import { errorMessage } from '../components/errorMessage'
import { notifySuccess } from '../components/notify'

const INVITE_CODE = /^[A-Za-z0-9_-]{22}$/

/** V-5. 기준: docs/screen-flow.md 5장, docs/ui-guide.md 6장 입력, docs/api-spec.md 6장 */
export function JoinProjectPage() {
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [requestError, setRequestError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return

    setRequestError('')
    const trimmed = code.trim()
    if (!INVITE_CODE.test(trimmed)) {
      setFieldError('영문자, 숫자, 하이픈(-), 밑줄(_)로 된 22자 초대 코드를 입력하세요.')
      return
    }

    setFieldError('')
    setSubmitting(true)
    try {
      const { project_id } = await projectsApi.acceptInvite(trimmed)
      notifySuccess('프로젝트에 참여했습니다.')
      navigate(`/projects/${project_id}`, { replace: true })
    } catch (error) {
      if (error instanceof ApiError && error.code === 'invalid_invite') {
        setFieldError('초대 코드가 잘못되었거나 만료되었습니다. 팀장에게 최신 코드를 요청하세요.')
      } else {
        setRequestError(errorMessage(error))
      }
      setSubmitting(false)
    }
  }

  return (
    <Stack gap="lg">
      <Title order={1}>초대 코드 입력</Title>
      <div className="form-layout">
        <form className="panel panel-body" onSubmit={(event) => void submit(event)} noValidate>
          <Stack gap="lg">
            <TextInput
              label="초대 코드"
              description="대소문자를 구분합니다."
              value={code}
              error={fieldError || undefined}
              required
              disabled={submitting}
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                setCode(event.currentTarget.value)
                setFieldError('')
                setRequestError('')
              }}
            />
            {requestError && <Alert color="danger" role="alert">{requestError}</Alert>}
            <Group justify="flex-end" gap="sm">
              <Button component={Link} to="/projects" variant="default">취소</Button>
              <Button type="submit" loading={submitting}>프로젝트 참여</Button>
            </Group>
          </Stack>
        </form>
        <aside className="form-aside">
          <Text c="dimmed" size="sm">팀장이 발급한 초대 코드로 프로젝트에 참여할 수 있습니다.</Text>
        </aside>
      </div>
    </Stack>
  )
}
