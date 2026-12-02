import { MantineProvider } from '@mantine/core'
import { DatesProvider } from '@mantine/dates'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Activity, ProjectDetail } from '../api/projects'
import type { Me } from '../api/types'
import { routes } from '../router'
import { theme } from '../theme'

const fetchMock = vi.fn<typeof fetch>()
const activitiesPath = '/api/projects/12/activities'

const student: Me = {
  user: { id: 7, github_id: 1234567, login: 'student-a', role: 'STUDENT', name: '홍길동' },
  auth: 'github',
  csrf_token: 'token',
  consent_required: false,
  profile_required: false,
}

const project: ProjectDetail = {
  id: 12,
  name: 'RepoScope',
  team_name: '이클립스',
  description: null,
  starts_on: null,
  ends_on: null,
  status: 'DEVELOPMENT',
  visibility: 'STUDENTS',
  my_role: 'LEADER',
  archived: false,
  can_edit: true,
  created_at: '2026-10-20T01:00:00Z',
  members: [
    { user_id: 7, name: '홍길동', login: 'student-a', github_id: 1234567, role: 'LEADER' },
    { user_id: 8, name: '김철수', login: 'student-b', github_id: 7654321, role: 'MEMBER' },
  ],
  repos: [
    { repo_id: 1, full_name: 'team/web', is_private: false, is_primary: true, collect_status: 'COLLECTING' },
    { repo_id: 2, full_name: 'team/api', is_private: true, is_primary: false, collect_status: 'COLLECTING' },
  ],
}

function activity(overrides: Partial<Activity>): Activity {
  return {
    id: 1,
    kind: 'PR',
    ref: '42',
    parent_ref: null,
    title: '저장소 목록 화면 추가',
    state: 'merged',
    actor_login: 'student-a',
    actor_name: '홍길동',
    repo_full_name: 'team/web',
    occurred_at: '2026-11-06T01:23:45Z',
    merged_at: '2026-11-06T05:00:00Z',
    url: 'https://github.com/team/web/pull/42',
    ...overrides,
  }
}

const items: Activity[] = [
  activity({ id: 5 }),
  activity({ id: 4, kind: 'REVIEW', ref: '900', parent_ref: '42', title: null, url: 'https://github.com/team/web/pull/42#pullrequestreview-900' }),
  activity({ id: 3, kind: 'COMMIT', ref: 'abcdef1234', title: '목록 쿼리 수정', actor_login: 'outsider', actor_name: null, url: 'https://github.com/team/web/commit/abcdef1234' }),
  activity({ id: 2, kind: 'ISSUE', ref: '7', title: '로그인 오류', repo_full_name: 'team/api', url: 'https://github.com/team/api/issues/7' }),
]

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function mockApi({
  detail = {},
  list = () => json({ items, page: 1, size: 50, total: items.length }),
}: { detail?: Partial<ProjectDetail>; list?: (url: URL) => Response } = {}) {
  const calls: URL[] = []
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(String(input), 'http://localhost')
    calls.push(url)
    if (url.pathname === '/api/me') return json(student)
    if (url.pathname === '/api/projects/12') return json({ ...project, ...detail })
    if (url.pathname === activitiesPath) return list(url)
    return json({ error: 'not_found', message: '없음' }, 404)
  })
  return () => calls.filter((url) => url.pathname === activitiesPath)
}

function renderAt(path: string) {
  render(
    <MantineProvider theme={theme}>
      <DatesProvider settings={{ locale: 'ko', firstDayOfWeek: 1 }}>
        <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
      </DatesProvider>
    </MantineProvider>,
  )
}

beforeEach(() => vi.stubGlobal('fetch', fetchMock))

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

describe('V-7 활동', () => {
  it('조건 없이 최신 5개를 받아 보이고 전체 활동 보기 링크를 둔다', async () => {
    const activityCalls = mockApi()
    renderAt('/projects/12/activity')

    const section = (await screen.findByRole('heading', { name: '최근 활동' })).closest('section')!
    const link = within(section).getByRole('link', { name: '저장소 목록 화면 추가' })
    expect(link.getAttribute('href')).toBe('https://github.com/team/web/pull/42')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(within(section).getByRole('link', { name: 'PR #42 리뷰' })).toBeTruthy()
    expect(within(section).getByText(/미연결 작성자, team\/web/)).toBeTruthy()
    expect(within(section).getByRole('link', { name: '전체 활동 보기' }).getAttribute('href')).toBe('/projects/12/activity/all')

    const params = activityCalls()[0].searchParams
    expect(params.get('size')).toBe('5')
    expect(params.get('page')).toBe('1')
    expect([...params.keys()].sort()).toEqual(['page', 'size'])
  })

  it('저장소가 없으면 팀장에게 연결 버튼을 보인다', async () => {
    const empty = () => json({ items: [], page: 1, size: 5, total: 0 })
    mockApi({ detail: { repos: [] }, list: empty })
    renderAt('/projects/12/activity')
    expect(await screen.findByText(/연결한 저장소가 없습니다/)).toBeTruthy()
    expect(screen.getByRole('link', { name: '저장소 연결' }).getAttribute('href')).toBe('/projects/12/repos')
  })

  it('팀원에게는 저장소 연결 버튼을 보이지 않는다', async () => {
    mockApi({ detail: { repos: [], my_role: 'MEMBER', can_edit: false }, list: () => json({ items: [], page: 1, size: 5, total: 0 }) })
    renderAt('/projects/12/activity')
    expect(await screen.findByText(/팀장이 저장소를 연결하면/)).toBeTruthy()
    expect(screen.queryByRole('link', { name: '저장소 연결' })).toBeNull()
  })

  it('과거 기록을 가져오는 중이고 활동이 없으면 진행 안내를 보인다', async () => {
    const backfilling = project.repos.map((repo, i) => (i === 0 ? { ...repo, collect_status: 'BACKFILLING' as const } : repo))
    mockApi({ detail: { repos: backfilling }, list: () => json({ items: [], page: 1, size: 5, total: 0 }) })
    renderAt('/projects/12/activity')
    expect(await screen.findByText(/과거 기록을 가져오는 중입니다/)).toBeTruthy()
  })

  it('저장소가 있고 활동이 없으면 아직 수집한 활동이 없다고 안내한다', async () => {
    mockApi({ list: () => json({ items: [], page: 1, size: 5, total: 0 }) })
    renderAt('/projects/12/activity')
    expect(await screen.findByText(/아직 수집한 활동이 없습니다/)).toBeTruthy()
    expect(screen.queryByRole('link', { name: '전체 활동 보기' })).toBeNull()
  })
})

describe('V-8 전체 활동', () => {
  it('표에 종류, 제목, 작성자, 저장소, 시각을 보이고 전체 건수를 표시한다', async () => {
    mockApi()
    renderAt('/projects/12/activity/all')

    const table = await screen.findByRole('table', { name: '활동 목록' })
    const headers = within(table).getAllByRole('columnheader').map((th) => th.textContent)
    expect(headers).toEqual(['종류', '제목', '작성자', '저장소', '시각'])
    const rows = within(table).getAllByRole('row').slice(1)
    expect(within(rows[0]).getByText('PR')).toBeTruthy()
    expect(within(rows[2]).getByText('커밋')).toBeTruthy()
    expect(within(rows[2]).getByText('미연결 작성자')).toBeTruthy()
    expect(within(rows[3]).getByRole('link', { name: '로그인 오류' }).getAttribute('href')).toBe('https://github.com/team/api/issues/7')
    expect(within(rows[3]).getByText('team/api')).toBeTruthy()
    expect(screen.getByText('전체 4건')).toBeTruthy()
  })

  it('GitHub 링크가 없는 활동은 제목을 링크 없이 보인다', async () => {
    mockApi({ list: () => json({ items: [activity({ url: null, title: '링크 없는 PR' })], page: 1, size: 50, total: 1 }) })
    renderAt('/projects/12/activity/all')

    const table = await screen.findByRole('table', { name: '활동 목록' })
    expect(within(table).getByText('링크 없는 PR')).toBeTruthy()
    expect(within(table).queryByRole('link')).toBeNull()
  })

  it('종류·작성자·저장소 조건을 함께 보내고 조건을 바꾸면 첫 페이지부터 조회한다', async () => {
    const activityCalls = mockApi({
      list: (url) => json({ items, page: Number(url.searchParams.get('page')), size: 50, total: 120 }),
    })
    renderAt('/projects/12/activity/all')

    await userEvent.click(await screen.findByRole('button', { name: '2' }))
    await waitFor(() => expect(activityCalls().at(-1)!.searchParams.get('page')).toBe('2'))

    await userEvent.selectOptions(screen.getByRole('combobox', { name: '종류' }), '이슈')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: '작성자' }), '김철수 (student-b)')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: '저장소' }), 'team/api')

    await waitFor(() => {
      const params = activityCalls().at(-1)!.searchParams
      expect(params.get('kind')).toBe('ISSUE')
      expect(params.get('actor')).toBe('student-b')
      expect(params.get('repo_id')).toBe('2')
      expect(params.get('page')).toBe('1')
      expect(params.get('size')).toBe('50')
    })
  })

  it('기간을 날짜로 보낸다', async () => {
    const activityCalls = mockApi()
    renderAt('/projects/12/activity/all')

    await screen.findByRole('table', { name: '활동 목록' })
    await userEvent.type(screen.getByRole('textbox', { name: '시작일' }), '2026-11-02')
    await userEvent.type(screen.getByRole('textbox', { name: '종료일' }), '2026-11-08')
    await userEvent.tab()

    await waitFor(() => {
      const params = activityCalls().at(-1)!.searchParams
      expect(params.get('from')).toBe('2026-11-02')
      expect(params.get('to')).toBe('2026-11-08')
    })
  })

  it('조건에 맞는 활동이 없으면 안내하고 조건을 초기화할 수 있다', async () => {
    const activityCalls = mockApi({
      list: (url) =>
        url.searchParams.get('kind')
          ? json({ items: [], page: 1, size: 50, total: 0 })
          : json({ items, page: 1, size: 50, total: items.length }),
    })
    renderAt('/projects/12/activity/all')

    await screen.findByRole('table', { name: '활동 목록' })
    await userEvent.selectOptions(screen.getByRole('combobox', { name: '종류' }), '리뷰')
    expect(await screen.findByText(/조건에 맞는 활동이 없습니다/)).toBeTruthy()

    await userEvent.click(screen.getByRole('button', { name: '조건 초기화' }))
    expect(await screen.findByRole('table', { name: '활동 목록' })).toBeTruthy()
    expect(activityCalls().at(-1)!.searchParams.get('kind')).toBeNull()
  })
})
