import { ApiError } from '../api/client'
import type { ProjectInput, Visibility } from '../api/projects'

/** 입력 중인 값. 날짜는 `YYYY-MM-DD` 문자열이다. */
export interface ProjectFormValues {
  name: string
  team_name: string
  description: string
  starts_on: string | null
  ends_on: string | null
  visibility: Visibility
}

export type ProjectField = keyof ProjectFormValues
export type ProjectFieldErrors = Partial<Record<ProjectField, string>>

export const emptyProjectForm: ProjectFormValues = {
  name: '',
  team_name: '',
  description: '',
  starts_on: null,
  ends_on: null,
  visibility: 'TEAM',
}

/** 기준: docs/feature-spec.md R-3 */
export function validateProject(values: ProjectFormValues): ProjectFieldErrors {
  const errors: ProjectFieldErrors = {}
  const name = values.name.trim()
  if (name.length < 1 || name.length > 100) errors.name = '프로젝트 이름을 1~100자로 입력하세요.'
  if (values.team_name.trim().length > 50) errors.team_name = '팀 이름은 50자 이하로 입력하세요.'
  if (values.description.trim().length > 500) errors.description = '설명은 500자 이하로 입력하세요.'
  if (values.starts_on && values.ends_on && values.ends_on < values.starts_on) {
    errors.ends_on = '종료일은 시작일과 같거나 뒤여야 합니다.'
  }
  return errors
}

export function toProjectInput(values: ProjectFormValues): ProjectInput {
  return {
    name: values.name.trim(),
    team_name: values.team_name.trim() || null,
    description: values.description.trim() || null,
    starts_on: values.starts_on || null,
    ends_on: values.ends_on || null,
    visibility: values.visibility,
  }
}

const FIELDS: ProjectField[] = ['name', 'team_name', 'description', 'starts_on', 'ends_on', 'visibility']

/** 서버의 필드별 오류를 입력란 아래 문구로 바꾼다. 입력란에 붙일 수 없으면 null이다. */
export function projectFieldErrorsFrom(error: unknown): ProjectFieldErrors | null {
  if (!(error instanceof ApiError) || error.code !== 'invalid_request' || !error.fields) return null
  const errors: ProjectFieldErrors = {}
  for (const field of FIELDS) {
    if (error.fields[field]) errors[field] = error.fields[field]
  }
  return Object.keys(errors).length > 0 ? errors : null
}

/** `학생 모두`를 고르면 선택 아래에 표시하는 안내. 기준: docs/feature-spec.md R-3 */
export const PUBLIC_NOTICE = [
  '연결된 비공개 저장소의 이름과 커밋·PR·이슈 제목이 다른 팀 학생에게 보입니다.',
  '코드와 변경 내용은 보이지 않습니다.',
  '대표 저장소가 비공개 저장소여도 README가 다른 팀 학생에게 보입니다.',
]
