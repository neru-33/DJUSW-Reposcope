import { MantineProvider } from '@mantine/core'
import { Notifications, notifications } from '@mantine/notifications'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectDetail, ProjectSummary } from '../api/projects'
import type { Me } from '../api/types'
import type { StudentAccount } from '../api/users'
import { routes } from '../router'
import { theme } from '../theme'

const fetchMock = vi.fn<typeof fetch>()
const admin: Me = {
  user: { id: 1, github_id: null, login: 'operator-example', role: 'ADMIN', name: null },
  auth: 'operator',
  csrf_token: 'session-token',
  consent_required: true,
  profile_required: false,
}
const project: ProjectSummary = {
  id: 12,
  name: '활동 시각화',
  team_name: '예시 팀',
  description: '프로젝트 예시',
  status: 'DEVELOPMENT',
  visibility: 'TEAM',
  my_role: null,
  leader_name: '테스트 팀장',
  member_count: 4,
  last_activity_at: '2025-01-15T12:00:00Z',
  weekly_activity: [],
  archived: false,
}
const archived: ProjectSummary = {
  ...project, id: 13, name: '보관 프로젝트', status: 'DONE', archived: true, last_activity_at: null,
}
const student: StudentAccount = {
  id: 23,
  name: '테스트 학생',
  student_id: '20260001',
  department: '컴퓨터공학과',
  login: 'student-example',
  role: 'STUDENT',
  disabled: false,
  registered_at: '2026-10-20T01:00:00Z',
}
const guest: StudentAccount = {
  id: 24, name: null, student_id: null, department: null, login: 'guest-example',
  role: 'GUEST', disabled: false, registered_at: null,
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function list<T>(items: T[], page = 1, total = items.length) {
  return json({ items, page, size: 50, total })
}

function mockApi(handler: (url: URL, init?: RequestInit) => Response | undefined, role = admin.user.role) {
  fetchMock.mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://localhost')
    if (url.pathname === '/api/me') return json({ ...admin, user: { ...admin.user, role } })
    return handler(url, init) ?? json({ error: 'not_found' }, 404)
  })
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <MantineProvider theme={theme}>
      <Notifications />
      <RouterProvider router={router} />
    </MantineProvider>,
  )
  return router
}

function requests(path: string, method = 'GET') {
  return fetchMock.mock.calls.filter(([url, init]) => (
    new URL(String(url), 'http://localhost').pathname === path && init?.method === method
  ))
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  fetchMock.mockReset()
  notifications.clean()
  vi.unstubAllGlobals()
})

describe('V-15 전체 프로젝트', () => {
  it('목록과 필터를 표시하고 검색 또는 필터 변경 시 첫 페이지를 조회한다', async () => {
    mockApi((url) => {
      if (url.pathname !== '/api/projects') return
      const q = url.searchParams.get('q')
      const status = url.searchParams.get('status')
      const included = url.searchParams.get('include_archived') === 'true'
      const page = Number(url.searchParams.get('page'))
      if (!q && !status && !included) return page === 1 ? list([project], 1, 51) : list([{ ...project, name: '두 번째 페이지' }], 2, 51)
      return list(q === '보관' && status === 'DONE' && included ? [archived] : [])
    })
    renderAt('/admin/projects')
    const user = userEvent.setup()

    const row = await screen.findByRole('link', { name: /활동 시각화/ })
    expect(row.getAttribute('href')).toBe('/projects/12')
    expect(within(row).getByText('팀장 테스트 팀장, 팀원 4명')).toBeTruthy()
    expect(within(row).getByText('개발')).toBeTruthy()
    expect(within(row).getByText('2025-01-15')).toBeTruthy()
    expect(screen.queryByText('보관됨')).toBeNull()
    expect(new URL(String(requests('/api/projects')[0][0]), 'http://localhost').searchParams.get('include_archived')).toBe('false')

    await user.click(screen.getByRole('button', { name: '2' }))
    expect(await screen.findByText('두 번째 페이지')).toBeTruthy()
    await user.type(screen.getByRole('searchbox', { name: '프로젝트 이름 검색' }), '보관')
    await user.click(screen.getByRole('radio', { name: '완료' }))
    await user.click(screen.getByRole('checkbox', { name: '보관된 프로젝트 포함' }))
    const result = await screen.findByRole('link', { name: /보관 프로젝트/ })

    expect(within(result).getByText('보관됨')).toBeTruthy()
    const url = new URL(String(requests('/api/projects').at(-1)?.[0]), 'http://localhost')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: '보관', status: 'DONE', include_archived: 'true', page: '1', size: '50',
    })
    expect(screen.queryByText('활동 시각화')).toBeNull()
  })

  it('등록된 프로젝트가 없는 경우와 필터 결과가 없는 경우를 안내한다', async () => {
    mockApi((url) => url.pathname === '/api/projects' ? list([]) : undefined)
    renderAt('/admin/projects')

    expect(await screen.findByText('등록된 프로젝트가 없습니다.')).toBeTruthy()
    await userEvent.click(screen.getByRole('radio', { name: '검증' }))
    expect(await screen.findByText(/조건에 맞는 프로젝트가 없습니다/)).toBeTruthy()
  })

  it('교수는 프로젝트 개요를 읽기 전용으로 열고 사용자 관리 메뉴를 보지 않는다', async () => {
    const detail: ProjectDetail = {
      id: project.id, name: project.name, team_name: null, description: null, starts_on: null, ends_on: null,
      status: project.status, visibility: 'TEAM', my_role: null, archived: false, can_edit: false,
      created_at: '2026-10-01T01:00:00Z', members: [], repos: [],
    }
    mockApi((url) => {
      if (url.pathname === '/api/projects') return list([project])
      if (url.pathname === '/api/projects/12') return json(detail)
      if (url.pathname === '/api/projects/12/readme') return json({ available: false, reason: 'NO_PRIMARY_REPO' })
      if (url.pathname === '/api/projects/12/deliverables') return list([])
    }, 'PROFESSOR')
    renderAt('/admin/projects')

    await userEvent.click(await screen.findByRole('link', { name: /활동 시각화/ }))
    expect(await screen.findByRole('heading', { level: 1, name: project.name })).toBeTruthy()
    expect(screen.getByRole('tab', { name: '팀원' })).toBeTruthy()
    expect(screen.queryByRole('tab', { name: '설정' })).toBeNull()
    expect(screen.queryByRole('button', { name: '저장소 연결' })).toBeNull()
    expect(screen.queryByRole('link', { name: '사용자 관리' })).toBeNull()
  })
})

describe('V-16 사용자 관리', () => {
  it('사용자 표를 표시하고 학번 검사, 중복 오류, 저장 뒤 목록 갱신을 처리한다', async () => {
    let account = student
    mockApi((url, init) => {
      if (url.pathname === '/api/admin/users') return list([account, guest])
      if (url.pathname !== '/api/admin/users/23' || init?.method !== 'PATCH') return
      const changes = JSON.parse(String(init.body))
      if (changes.student_id === '20260002') {
        return json({ error: 'duplicate_student_id', message: '이미 등록된 학번입니다.' }, 409)
      }
      account = { ...account, ...changes }
      return json(account)
    })
    renderAt('/admin/users')
    const user = userEvent.setup()
    const table = await screen.findByRole('table', { name: '사용자 목록' })
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent))
      .toEqual(['이름', '학번', '학과', 'GitHub 로그인 이름', '직위', '상태', '관리'])
    const row = within(table).getByRole('row', { name: /student-example/ })
    expect(within(row).getByText('컴퓨터공학과')).toBeTruthy()
    expect(within(row).getByText('활성')).toBeTruthy()
    expect(within(table).getByRole('row', { name: /guest-example/ }).textContent).toContain('가입 전')
    expect(screen.queryByRole('searchbox')).toBeNull()

    await user.click(within(row).getByRole('button', { name: '수정' }))
    const dialog = within(await screen.findByRole('dialog', { name: '사용자 정보 수정' }))
    const name = dialog.getByRole('textbox', { name: '이름' })
    const studentId = dialog.getByRole('textbox', { name: '학번' })
    const save = dialog.getByRole('button', { name: '저장' })
    expect(dialog.queryByLabelText('학과')).toBeNull()

    // 가입 화면처럼 입력한 값을 고치지 않고, 저장할 때 숫자 8자리인지 검사한다.
    for (const invalid of ['2026ab12', '202600029', '2026000']) {
      await user.clear(studentId)
      await user.type(studentId, invalid)
      expect((studentId as HTMLInputElement).value).toBe(invalid)
      await user.click(save)
      expect(dialog.getByText('학번 8자리를 숫자로 입력하세요.')).toBeTruthy()
    }
    expect(requests('/api/admin/users/23', 'PATCH')).toHaveLength(0)

    await user.clear(studentId)
    await user.type(studentId, '20260002')
    await user.click(save)
    const duplicate = await dialog.findByText(/이미 등록된 학번입니다/)
    expect(studentId.getAttribute('aria-describedby')).toBe(duplicate.id)

    await user.clear(name)
    await user.type(name, '수정된 학생')
    await user.clear(studentId)
    await user.type(studentId, '00260003')
    await user.click(save)

    expect(await screen.findByText('수정된 학생')).toBeTruthy()
    expect(screen.getByText('00260003')).toBeTruthy()
    expect(await screen.findByText('사용자 정보를 저장했습니다.')).toBeTruthy()
    const calls = requests('/api/admin/users/23', 'PATCH')
    expect(calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      { student_id: '20260002' },
      { name: '수정된 학생', student_id: '00260003' },
    ])
    expect(new Headers(calls[1][1]?.headers).get('X-CSRF-Token')).toBe('session-token')
    expect(requests('/api/admin/users')).toHaveLength(2)
  })

  it('가입 전 계정에서 값이 없는 학번을 그대로 두고 이름을 수정할 수 있다', async () => {
    let account = guest
    mockApi((url, init) => {
      if (url.pathname === '/api/admin/users') return list([account])
      if (url.pathname !== '/api/admin/users/24' || init?.method !== 'PATCH') return
      account = { ...account, ...JSON.parse(String(init.body)) }
      return json(account)
    }, 'SUPER_ADMIN')
    renderAt('/admin/users')
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: '수정' }))
    await user.type(screen.getByRole('textbox', { name: '이름' }), '가입 전 예시')
    await user.click(screen.getByRole('button', { name: '저장' }))

    expect(await screen.findByText('가입 전 예시')).toBeTruthy()
    expect(JSON.parse(String(requests('/api/admin/users/24', 'PATCH')[0][1]?.body))).toEqual({ name: '가입 전 예시' })
  })

  it('확인 후 비활성화하고 해제하며 두 동작 뒤 목록을 다시 불러온다', async () => {
    let disabled = false
    mockApi((url, init) => {
      if (url.pathname === '/api/admin/users') return list([{ ...student, disabled }])
      if (init?.method !== 'POST') return
      if (url.pathname === '/api/admin/users/23/disable') disabled = true
      else if (url.pathname === '/api/admin/users/23/enable') disabled = false
      else return
      return new Response(null, { status: 204 })
    })
    renderAt('/admin/users')
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: '비활성화' }))
    const dialog = within(await screen.findByRole('dialog', { name: '사용자 비활성화' }))
    expect(dialog.getByText(/현재 세션이 종료됩니다/)).toBeTruthy()
    expect(requests('/api/admin/users/23/disable', 'POST')).toHaveLength(0)
    await user.click(dialog.getByRole('button', { name: '취소' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(requests('/api/admin/users/23/disable', 'POST')).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: '비활성화' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '비활성화' }))
    expect(await screen.findByText('사용자를 비활성화했습니다.')).toBeTruthy()
    expect(await screen.findByText('비활성', { exact: true })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '비활성화 해제' }))

    expect(await screen.findByText('사용자 비활성화를 해제했습니다.')).toBeTruthy()
    expect(await screen.findByText('활성', { exact: true })).toBeTruthy()
    expect(requests('/api/admin/users/23/disable', 'POST')).toHaveLength(1)
    expect(requests('/api/admin/users/23/enable', 'POST')).toHaveLength(1)
    expect(requests('/api/admin/users')).toHaveLength(3)
  })

  it('목록 오류 후 재시도하면 빈 상태를 표시한다', async () => {
    mockApi((url) => {
      if (url.pathname !== '/api/admin/users') return
      return requests('/api/admin/users').length === 1 ? json({ error: 'internal_error' }, 500) : list([])
    })
    renderAt('/admin/users')

    await userEvent.click(await screen.findByRole('button', { name: '다시 시도' }))
    expect(await screen.findByText('등록된 사용자 계정이 없습니다.')).toBeTruthy()
  })

  it('교수가 직접 주소를 열면 사용자 목록을 요청하지 않고 권한 오류를 표시한다', async () => {
    mockApi(() => undefined, 'PROFESSOR')
    renderAt('/admin/users')

    expect(await screen.findByRole('heading', { name: '볼 수 있는 권한이 없습니다' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: '사용자 관리' })).toBeNull()
    expect(requests('/api/admin/users')).toHaveLength(0)
  })
})
