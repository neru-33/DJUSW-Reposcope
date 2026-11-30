import type { ProjectDetail } from '../api/projects'
import type { Me } from '../api/types'

/** 이 프로젝트에서 사용자가 할 수 있는 일. 버튼 표시에 쓰고, 실제 권한은 API가 검사한다. */
export interface ProjectAccess {
  /** 팀원, 교수, 운영자. 아니면 공개 프로젝트를 보는 다른 팀 학생이다. */
  canViewAll: boolean
  /** 팀장과 운영자. 보관 여부와 관계없이 설정 탭을 본다. */
  canManage: boolean
  /** 지금 수정할 수 있는지. 보관한 프로젝트는 false다. */
  canEdit: boolean
}

export function projectAccess(project: ProjectDetail, me: Me | null): ProjectAccess {
  const role = me?.user.role
  const staff = role === 'ADMIN' || role === 'SUPER_ADMIN'
  return {
    canViewAll: project.my_role !== null || role === 'PROFESSOR' || staff,
    canManage: project.my_role === 'LEADER' || staff,
    canEdit: project.can_edit,
  }
}
