import { MantineProvider } from '@mantine/core'
import { Notifications, notifications } from '@mantine/notifications'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LinkedRepo, ProjectDetail, RepoCandidate } from '../api/projects'
import type { Me } from '../api/types'
import { PUBLIC_NOTICE } from '../components/projectForm'
import { routes } from '../router'
import { theme } from '../theme'

const fetchMock = vi.fn<typeof fetch>()
const projectPath = '/api/projects/12'
const reposPath = `${projectPath}/repos`
const candidatesPath = `${projectPath}/repo-candidates`
const pagePath = '/projects/12/repos'
const installUrl = 'https://github.com/apps/reposcope-djusw/installations/new'

const student: Me = {
  user: { id: 7, github_id: 1234567, login: 'student-a', role: 'STUDENT', name: '테스트 학생' },
  auth: 'github',
  csrf_token: 'test-token',
  consent_required: false,
  profile_required: false,
}

const operator: Me = {
  ...student,
  user: { id: 8, github_id: null, login: 'operator-a', role: 'ADMIN', name: null },
  auth: 'operator',
}

const project: ProjectDetail = {
  id: 12,
  name: 'RepoScope',
  team_name: '테스트 팀',
  description: null,
  starts_on: null,
  ends_on: null,
  status: 'DEVELOPMENT',
  visibility: 'STUDENTS',
  my_role: 'LEADER',
  archived: false,
  can_edit: true,
  created_at: '2026-10-20T01:00:00Z',
  members: [],
  repos: [],
}

const linkedAt = '2026-10-21T01:00:00Z'
const lastActivityAt = '2026-11-07T01:23:45Z'
const linked: LinkedRepo[] = [
  { repo_id: 1, full_name: 'team/web', is_private: false, is_primary: true, collect_status: 'COLLECTING', last_activity_at: lastActivityAt, linked_at: linkedAt },
  { repo_id: 2, full_name: 'team/api', is_private: true, is_primary: false, collect_status: 'BACKFILLING', last_activity_at: null, linked_at: linkedAt },
  { repo_id: 3, full_name: 'team/old', is_private: false, is_primary: false, collect_status: 'UNLINKED', last_activity_at: null, linked_at: linkedAt },
]
const candidates: RepoCandidate[] = [
  { repo_id: 4, full_name: 'team/private', is_private: true },
  { repo_id: 5, full_name: 'team/public', is_private: false },
]

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

type Call = { path: string; method: string; body: unknown }

function mockApi({
  me = student,
  detail = {},
  handle,
}: { me?: Me; detail?: Partial<ProjectDetail>; handle?: (call: Call) => Response | undefined } = {}) {
  const calls: Call[] = []
  fetchMock.mockImplementation(async (input, init) => {
    const path = new URL(String(input), 'http://localhost').pathname
    const call = { path, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined }
    calls.push(call)
    const response = handle?.(call)
    if (response) return response
    if (path === '/api/me') return json(me)
    if (path === projectPath) return json({ ...project, ...detail })
    if (path === reposPath && call.method === 'GET') return json({ items: linked })
    if (path === candidatesPath) return json({ install_url: installUrl, items: candidates })
    return json({ error: 'not_found', message: '없음' }, 404)
  })
  return calls
}

function renderRepos() {
  const router = createMemoryRouter(routes, { initialEntries: [pagePath] })
  render(
    <MantineProvider theme={theme}>
      <Notifications />
      <RouterProvider router={router} />
    </MantineProvider>,
  )
}

beforeEach(() => vi.stubGlobal('fetch', fetchMock))

afterEach(() => {
  notifications.clean()
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

describe('V-11 저장소', () => {
  it('저장소 상자, 공개 여부, 수집 상태, 마지막 활동 시각, 대표 표시를 보인다', async () => {
    mockApi()
    renderRepos()

    const region = await screen.findByRole('region', { name: '연결된 저장소' })
    const [web, api, old] = await within(region).findAllByRole('listitem')
    expect(within(web).getByRole('link', { name: 'team/web GitHub에서 열기' }).getAttribute('href')).toBe('https://github.com/team/web')
    expect(within(web).getByText('공개')).toBeTruthy()
    expect(within(web).getByText('수집 중')).toBeTruthy()
    expect(within(web).getByText('대표')).toBeTruthy()
    expect(web.querySelector('time')?.dateTime).toBe(lastActivityAt)
    expect(web.querySelector('time')?.textContent).toBe(new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(lastActivityAt)))
    expect(within(api).getByLabelText('team/api 비공개 저장소')).toBeTruthy()
    expect(within(api).queryByRole('link')).toBeNull()
    expect(within(api).getByText('비공개')).toBeTruthy()
    expect(within(api).getByText('과거 기록 가져오는 중')).toBeTruthy()
    expect(within(api).getByText('없음')).toBeTruthy()
    expect(within(old).getByText('연결 해제됨')).toBeTruthy()
    expect(screen.getAllByText('대표')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /대표/ })).toBeNull()
    expect(screen.getByText(/App을 제거하거나 저장소 선택을 해제하면 수집이 멈춥니다/)).toBeTruthy()
  })

  it('팀장에게 설치, GitHub 재로그인, 연결, 연결 해제 동작을 표시한다', async () => {
    mockApi()
    renderRepos()

    const install = await screen.findByRole('link', { name: 'GitHub App 설치' })
    expect(install.getAttribute('href')).toBe(installUrl)
    expect(install.getAttribute('target')).toBe('_blank')
    expect(screen.getByText(/팀 저장소만 선택하세요/)).toBeTruthy()
    const refresh = screen.getByRole('link', { name: '연결 후보 새로고침' }) as HTMLAnchorElement
    const login = new URL(refresh.href)
    expect(login.pathname).toBe('/auth/github/login')
    expect(login.searchParams.get('next')).toBe(pagePath)
    expect(screen.getByRole('button', { name: '저장소 연결' })).toBeTruthy()
    expect(await screen.findAllByRole('button', { name: '연결 해제' })).toHaveLength(linked.length)
  })

  it.each([
    { label: '팀원', detail: { my_role: 'MEMBER', can_edit: false } },
    { label: '보관 프로젝트의 팀장', detail: { archived: true, can_edit: false } },
  ] satisfies { label: string; detail: Partial<ProjectDetail> }[])('$label 에게는 연결 관련 동작을 숨긴다', async ({ detail }) => {
    const calls = mockApi({ detail })
    renderRepos()

    await screen.findByText('수집 중')
    expect(screen.queryByRole('link', { name: 'GitHub App 설치' })).toBeNull()
    expect(screen.queryByRole('link', { name: '연결 후보 새로고침' })).toBeNull()
    expect(screen.queryByRole('button', { name: '저장소 연결' })).toBeNull()
    expect(screen.queryByRole('button', { name: '연결 해제' })).toBeNull()
    expect(calls.some((call) => call.path === candidatesPath)).toBe(false)
  })

  it('다른 팀 학생이 직접 열면 권한 없음을 표시하고 저장소 API를 호출하지 않는다', async () => {
    const calls = mockApi({ detail: { my_role: null, can_edit: false } })
    renderRepos()

    expect(await screen.findByText('볼 수 있는 권한이 없습니다')).toBeTruthy()
    expect(screen.queryByRole('tab', { name: '저장소' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'GitHub App 설치' })).toBeNull()
    expect(screen.queryByRole('button', { name: '저장소 연결' })).toBeNull()
    expect(screen.queryByRole('button', { name: '연결 해제' })).toBeNull()
    expect(calls.some((call) => call.path === reposPath || call.path === candidatesPath)).toBe(false)
  })

  it('운영자에게 팀장 안내와 해제만 표시하고, 확인 후 연결을 해제한다', async () => {
    let removed = false
    const calls = mockApi({
      me: operator,
      detail: { my_role: null },
      handle: ({ method, path }) => {
        if (path === `${reposPath}/1` && method === 'DELETE') {
          removed = true
          return new Response(null, { status: 204 })
        }
        if (path === reposPath && removed) return json({ items: [{ ...linked[1], is_primary: true }, linked[2]] })
      },
    })
    renderRepos()

    expect(await screen.findByText('GitHub App 설치와 저장소 연결은 팀장이 진행합니다.')).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'GitHub App 설치' })).toBeNull()
    expect(screen.queryByRole('button', { name: '저장소 연결' })).toBeNull()
    const web = (await screen.findByRole('link', { name: 'team/web GitHub에서 열기' })).closest('li')!
    await userEvent.click(within(web).getByRole('button', { name: '연결 해제' }))
    const confirmation = await screen.findByRole('dialog', { name: '저장소 연결을 해제할까요?' })
    expect(within(confirmation).getByText(/team\/web의 연결을 해제하면/)).toBeTruthy()
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false)
    await userEvent.click(within(confirmation).getByRole('button', { name: '취소' }))
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false)
    await userEvent.click(within(web).getByRole('button', { name: '연결 해제' }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '연결 해제' }))

    expect(await screen.findByText('저장소 연결을 해제했습니다.')).toBeTruthy()
    const apiRepo = (await screen.findByLabelText('team/api 비공개 저장소')).closest('li')!
    expect(within(apiRepo).getByText('대표')).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'team/web GitHub에서 열기' })).toBeNull()
    expect(calls.filter((call) => call.method === 'DELETE')).toEqual([{ path: `${reposPath}/1`, method: 'DELETE', body: undefined }])
    expect(calls.some((call) => call.path === candidatesPath)).toBe(false)
  })

  it.each(['STUDENTS', 'TEAM'] as const)('%s 프로젝트에서 비공개 후보의 공개 안내를 적용한다', async (visibility) => {
    mockApi({ detail: { visibility } })
    renderRepos()

    const select = await screen.findByRole('combobox', { name: '연결할 저장소' })
    const connect = screen.getByRole('button', { name: '저장소 연결' }) as HTMLButtonElement
    expect(connect.disabled).toBe(true)
    expect(screen.queryByRole('note', { name: '공개 안내' })).toBeNull()
    await userEvent.selectOptions(select, '4')
    expect(connect.disabled).toBe(false)
    if (visibility === 'STUDENTS') {
      const notice = screen.getByRole('note', { name: '공개 안내' })
      expect(within(notice).getAllByRole('listitem').map((item) => item.textContent)).toEqual(PUBLIC_NOTICE)
      expect(notice.compareDocumentPosition(connect) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    } else {
      expect(screen.queryByRole('note', { name: '공개 안내' })).toBeNull()
    }
    await userEvent.selectOptions(select, '5')
    expect(screen.queryByRole('note', { name: '공개 안내' })).toBeNull()
  })

  it('선택한 후보를 연결하고 목록과 후보를 갱신한다', async () => {
    let added = false
    const calls = mockApi({
      handle: ({ method, path }) => {
        if (method === 'POST' && path === reposPath) {
          added = true
          return new Response(null, { status: 201 })
        }
        if (added && path === reposPath) return json({ items: [...linked, { ...linked[1], ...candidates[0] }] })
        if (added && path === candidatesPath) return json({ install_url: installUrl, items: candidates.slice(1) })
      },
    })
    renderRepos()

    await userEvent.selectOptions(await screen.findByRole('combobox', { name: '연결할 저장소' }), '4')
    await userEvent.click(screen.getByRole('button', { name: '저장소 연결' }))

    expect(await screen.findByText('저장소를 연결했습니다.')).toBeTruthy()
    expect(await screen.findByLabelText('team/private 비공개 저장소')).toBeTruthy()
    expect(await screen.findByRole('option', { name: 'team/public (공개)' })).toBeTruthy()
    expect(screen.queryByRole('option', { name: 'team/private (비공개)' })).toBeNull()
    expect(calls.filter((call) => call.method === 'POST')).toEqual([{ path: reposPath, method: 'POST', body: { repo_id: 4 } }])
  })

  it.each([
    { status: 409, error: 'repo_already_linked', message: '이미 연결된 저장소입니다.', feedback: '이미 프로젝트에 연결된 저장소입니다. 다른 저장소를 선택하세요.' },
    { status: 403, error: 'forbidden', message: '연결할 수 있는 저장소가 아닙니다.', feedback: '연결할 수 있는 저장소가 아닙니다.' },
  ])('$status $error 이유를 알리고 목록과 후보를 다시 불러온다', async ({ status, error, message, feedback }) => {
    let attempted = false
    const calls = mockApi({
      handle: ({ method, path }) => {
        if (method === 'POST' && path === reposPath) {
          attempted = true
          return json({ error, message }, status)
        }
        if (attempted && path === candidatesPath) return json({ install_url: installUrl, items: [] })
      },
    })
    renderRepos()

    await userEvent.selectOptions(await screen.findByRole('combobox', { name: '연결할 저장소' }), '4')
    await userEvent.click(screen.getByRole('button', { name: '저장소 연결' }))

    expect(await screen.findByText(feedback)).toBeTruthy()
    expect(await screen.findByText('연결할 수 있는 저장소가 없습니다.')).toBeTruthy()
    expect(screen.queryByRole('combobox', { name: '연결할 저장소' })).toBeNull()
    expect(calls.filter((call) => call.path === reposPath && call.method === 'GET')).toHaveLength(2)
    expect(calls.filter((call) => call.path === candidatesPath)).toHaveLength(2)
  })

  it('연결된 저장소와 후보가 비어 있어도 GitHub App 설치를 안내한다', async () => {
    mockApi({
      handle: ({ path }) => {
        if (path === reposPath) return json({ items: [] })
        if (path === candidatesPath) return json({ install_url: installUrl, items: [] })
      },
    })
    renderRepos()

    expect(await screen.findByText(/연결한 저장소가 없습니다.*GitHub App을 설치해야 합니다/)).toBeTruthy()
    expect(await screen.findByRole('link', { name: 'GitHub App 설치' })).toBeTruthy()
    expect(screen.getByText('연결할 수 있는 저장소가 없습니다.')).toBeTruthy()
  })

  it('목록 조회 중 화면 틀을 유지하고 서버 오류가 나면 다시 시도할 수 있다', async () => {
    let requests = 0
    mockApi({
      handle: ({ path }) => {
        if (path === reposPath && ++requests === 1) return json({ error: 'internal_error' }, 500)
      },
    })
    renderRepos()

    const retry = await screen.findByRole('button', { name: '다시 시도' })
    expect(screen.getByRole('tab', { name: '저장소' })).toBeTruthy()
    expect(screen.getByText(/서버에서 요청을 처리하지 못했습니다/)).toBeTruthy()
    await userEvent.click(retry)
    expect(await screen.findByText('수집 중')).toBeTruthy()
  })
})
