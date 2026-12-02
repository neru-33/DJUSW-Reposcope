import { api } from './client'
import type { ListResponse } from './types'

/** 사용자 관리 목록 항목. 가입 전에는 이름, 학번, 학과, 가입 시각이 없을 수 있다. */
export interface StudentAccount {
  id: number
  name: string | null
  student_id: string | null
  department: string | null
  login: string
  role: 'STUDENT' | 'GUEST'
  disabled: boolean
  registered_at: string | null
}

export type StudentAccountChanges = Partial<Record<'name' | 'student_id', string>>

const path = '/api/admin/users'

export const usersApi = {
  list: (page: number, signal?: AbortSignal) =>
    api.get<ListResponse<StudentAccount>>(path, { page, size: 50 }, signal),
  update: (id: number, changes: StudentAccountChanges) => api.patch<StudentAccount>(`${path}/${id}`, changes),
  disable: (id: number) => api.post<void>(`${path}/${id}/disable`),
  enable: (id: number) => api.post<void>(`${path}/${id}/enable`),
}
