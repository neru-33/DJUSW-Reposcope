import { api } from './client'
import type { ListResponse } from './types'

/** 진행 상태. 기준: docs/api-spec.md 5장 */
export type ProjectStatus = 'PLANNING' | 'DEVELOPMENT' | 'VERIFICATION' | 'DONE'
export type Visibility = 'TEAM' | 'STUDENTS'
export type ProjectRole = 'LEADER' | 'MEMBER'

/** 목록 항목. `GET /api/projects`는 `my_role`, `GET /api/projects/public`은 `is_member`를 준다. */
export interface ProjectSummary {
  id: number
  name: string
  team_name: string | null
  description: string | null
  status: ProjectStatus
  visibility: Visibility
  my_role?: ProjectRole | null
  is_member?: boolean
  leader_name: string | null
  member_count: number
  last_activity_at: string | null
  /** 최근 16주의 주간 활동 수(커밋, PR, 이슈, 리뷰 합계). 마지막 값이 이번 주다. */
  weekly_activity: number[]
  archived: boolean
}

export interface ProjectMember {
  user_id: number
  name: string
  login: string
  github_id: number | null
  role: ProjectRole
}

/** 팀원 목록 항목. 기준: docs/api-spec.md 6장 */
export interface TeamMember {
  user_id: number
  name: string
  student_id: string
  login: string
  role: ProjectRole
  joined_at: string
}

/** 진행 상태 이력 항목. 기준: docs/api-spec.md 5장 */
export interface StatusChange {
  id: number
  from_status: ProjectStatus | null
  to_status: ProjectStatus
  changed_by_name: string | null
  memo: string | null
  changed_at: string
}

export interface ProjectInvite {
  code: string
  expires_at: string
}

export type RepoCollectStatus = 'BACKFILLING' | 'COLLECTING' | 'UNLINKED'

export interface ProjectRepo {
  repo_id: number
  full_name: string
  is_private: boolean
  is_primary: boolean
  collect_status: RepoCollectStatus
}

export interface LinkedRepo extends ProjectRepo {
  last_activity_at: string | null
  linked_at: string
}

export type ActivityKind = 'COMMIT' | 'PR' | 'ISSUE' | 'REVIEW'

/** 활동 목록 항목. 기준: docs/api-spec.md 9장 */
export interface Activity {
  id: number
  kind: ActivityKind
  ref: string
  parent_ref: string | null
  title: string | null
  state: string | null
  actor_login: string | null
  /** 팀원과 연결되지 않은 작성자는 `null`이다. */
  actor_name: string | null
  repo_full_name: string
  occurred_at: string
  merged_at: string | null
  /** GitHub 링크. 수집할 때 받지 못하면 `null`이다. */
  url: string | null
}

/** 활동·통계의 조회 기간. 날짜는 `YYYY-MM-DD`이고 한국 시간 기준이다. */
export interface ActivityPeriod {
  from: string | null
  to: string | null
}

export interface ActivityFilter extends ActivityPeriod {
  kind: ActivityKind | null
  actor: string | null
  repo_id: number | null
}

export interface ActivityCounts {
  commits: number
  pull_requests: number
  issues: number
  reviews: number
}

/** 프로젝트 통계. 기준: docs/api-spec.md 10장 */
export interface ProjectStats {
  summary: ActivityCounts & {
    open_pull_requests: number
    merged_pull_requests: number
    last_activity_at: string | null
  }
  weekly: (ActivityCounts & { week_start: string; merged_pull_requests: number })[]
  members: (ActivityCounts & { user_id: number; name: string; login: string })[]
  unlinked_actors: ActivityCounts
}

export type RepoCandidate = Pick<ProjectRepo, 'repo_id' | 'full_name' | 'is_private'>

export interface RepoCandidates {
  install_url: string
  items: RepoCandidate[]
}

/** `GET /api/projects/{id}` 응답 */
export interface ProjectDetail {
  id: number
  name: string
  team_name: string | null
  description: string | null
  starts_on: string | null
  ends_on: string | null
  status: ProjectStatus
  visibility: Visibility
  my_role: ProjectRole | null
  archived: boolean
  can_edit: boolean
  created_at: string
  members: ProjectMember[]
  repos: ProjectRepo[]
}

/** 등록·수정 요청 본문. 수정은 바꿀 필드만 보낸다. */
export interface ProjectInput {
  name: string
  team_name: string | null
  description: string | null
  starts_on: string | null
  ends_on: string | null
  visibility: Visibility
}

export type Readme =
  | {
      available: true
      repo_full_name: string
      is_private: boolean
      path: string
      html_url: string
      markdown: string
    }
  | { available: false; reason: 'NO_PRIMARY_REPO' | 'NOT_FOUND' }

export type DeliverableKind = 'DOCUMENT' | 'SLIDES' | 'DEMO_VIDEO' | 'REPOSITORY' | 'OTHER'

export interface DeliverableInput {
  kind: DeliverableKind
  title: string
  url: string
}

export interface Deliverable extends DeliverableInput {
  id: number
  created_by_name: string | null
  created_at: string
  can_edit: boolean
}

export type PublicSort = 'recent_activity' | 'name' | 'created'

function listDeliverables(id: number, page: number, signal?: AbortSignal) {
  return api.get<ListResponse<Deliverable>>(`/api/projects/${id}/deliverables`, { page, size: 50 }, signal)
}

export const projectsApi = {
  mine: (signal?: AbortSignal) =>
    api.get<ListResponse<ProjectSummary>>('/api/projects', { include_archived: true, size: 50 }, signal),
  all: (
    query: { q: string; status: ProjectStatus | null; include_archived: boolean; page: number },
    signal?: AbortSignal,
  ) => api.get<ListResponse<ProjectSummary>>('/api/projects', { ...query, q: query.q || undefined, size: 50 }, signal),
  public: (query: { q?: string; status?: ProjectStatus | null; sort: PublicSort; page: number }, signal?: AbortSignal) =>
    api.get<ListResponse<ProjectSummary>>(
      '/api/projects/public',
      { q: query.q || undefined, status: query.status, sort: query.sort, page: query.page, size: 50 },
      signal,
    ),
  detail: (id: string, signal?: AbortSignal) => api.get<ProjectDetail>(`/api/projects/${id}`, undefined, signal),
  readme: (id: string, signal?: AbortSignal) => api.get<Readme>(`/api/projects/${id}/readme`, undefined, signal),
  deliverables: listDeliverables,
  lastDeliverables: async (id: number, signal?: AbortSignal) => {
    const first = await listDeliverables(id, 1, signal)
    const lastPage = Math.ceil(first.total / first.size)
    return lastPage > 1 ? listDeliverables(id, lastPage, signal) : first
  },
  createDeliverable: (id: number, input: DeliverableInput) =>
    api.post<Deliverable>(`/api/projects/${id}/deliverables`, input),
  updateDeliverable: (id: number, deliverableId: number, changes: Partial<DeliverableInput>) =>
    api.patch<Deliverable>(`/api/projects/${id}/deliverables/${deliverableId}`, changes),
  deleteDeliverable: (id: number, deliverableId: number) =>
    api.delete<void>(`/api/projects/${id}/deliverables/${deliverableId}`),
  changeStatus: (id: number, status: ProjectStatus, memo: string) =>
    api.post<void>(`/api/projects/${id}/status`, { status, memo: memo.trim() || null }),
  statusHistory: (id: number, page: number, signal?: AbortSignal) =>
    api.get<ListResponse<StatusChange>>(`/api/projects/${id}/status-history`, { page, size: 50 }, signal),
  members: (id: number, page: number, signal?: AbortSignal) =>
    api.get<ListResponse<TeamMember>>(`/api/projects/${id}/members`, { page, size: 50 }, signal),
  issueInvite: (id: number) => api.post<ProjectInvite>(`/api/projects/${id}/invites`),
  acceptInvite: (code: string) => api.post<{ project_id: number }>('/api/invites/accept', { code }),
  changeMemberRole: (id: number, userId: number, role: ProjectRole) =>
    api.patch<Pick<TeamMember, 'user_id' | 'role'>>(`/api/projects/${id}/members/${userId}`, { role }),
  removeMember: (id: number, userId: number) => api.delete<void>(`/api/projects/${id}/members/${userId}`),
  create: (input: ProjectInput) => api.post<ProjectDetail>('/api/projects', input),
  update: (id: number, changes: Partial<ProjectInput>) => api.patch<ProjectDetail>(`/api/projects/${id}`, changes),
  archive: (id: number) => api.post<void>(`/api/projects/${id}/archive`),
  repos: (id: number, signal?: AbortSignal) => api.get<{ items: LinkedRepo[] }>(`/api/projects/${id}/repos`, undefined, signal),
  repoCandidates: (id: number, signal?: AbortSignal) =>
    api.get<RepoCandidates>(`/api/projects/${id}/repo-candidates`, undefined, signal),
  linkRepo: (id: number, repoId: number) => api.post<void>(`/api/projects/${id}/repos`, { repo_id: repoId }),
  unlinkRepo: (id: number, repoId: number) => api.delete<void>(`/api/projects/${id}/repos/${repoId}`),
  activities: (id: number, filter: ActivityFilter, page: number, size: number, signal?: AbortSignal) =>
    api.get<ListResponse<Activity>>(`/api/projects/${id}/activities`, { ...filter, page, size }, signal),
  stats: (id: number, period: ActivityPeriod, signal?: AbortSignal) =>
    api.get<ProjectStats>(`/api/projects/${id}/stats`, { ...period }, signal),
  setPrimaryRepo: (id: number, repoId: number) => api.post<void>(`/api/projects/${id}/repos/${repoId}/primary`),
}
