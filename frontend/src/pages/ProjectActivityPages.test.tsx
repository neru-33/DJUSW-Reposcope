import { MantineProvider } from '@mantine/core'
import { DatesProvider } from '@mantine/dates'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Activity, ProjectDetail, ProjectStats } from '../api/projects'
import type { Me } from '../api/types'
import { routes } from '../router'
import { theme } from '../theme'

const fetchMock = vi.fn<typeof fetch>()
const activitiesPath = '/api/projects/12/activities'
const statsPath = '/api/projects/12/stats'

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
  activity({ id: 5, occurred_at: '2026-11-06T15:23:45Z', merged_at: '2026-11-07T05:00:00Z' }),
  activity({ id: 4, kind: 'REVIEW', ref: '900', parent_ref: '42', title: null, url: 'https://github.com/team/web/pull/42#pullrequestreview-900' }),
  activity({ id: 3, kind: 'COMMIT', ref: 'abcdef1234', title: '목록 쿼리 수정', actor_login: 'outsider', actor_name: null, url: 'https://github.com/team/web/commit/abcdef1234' }),
  activity({ id: 2, kind: 'ISSUE', ref: '7', title: '로그인 오류', repo_full_name: 'team/api', url: 'https://github.com/team/api/issues/7' }),
]

const zero = { commits: 0, pull_requests: 0, issues: 0, reviews: 0 }
const emptyStats: ProjectStats = {
  summary: { ...zero, open_pull_requests: 0, merged_pull_requests: 0, last_activity_at: null },
  weekly: [],
  members: [
    { user_id: 8, name: '김철수', login: 'student-b', ...zero },
    { user_id: 7, name: '홍길동', login: 'student-a', ...zero },
  ],
  unlinked_actors: zero,
}
const projectStats: ProjectStats = {
  summary: {
    commits: 1, pull_requests: 1, issues: 1, reviews: 1, open_pull_requests: 0, merged_pull_requests: 1,
    last_activity_at: items[0].occurred_at,
  },
  weekly: [{ week_start: '2026-11-02', commits: 1, pull_requests: 1, merged_pull_requests: 1, issues: 1, reviews: 1 }],
  members: [emptyStats.members[0], { ...emptyStats.members[1], pull_requests: 1, reviews: 1, issues: 1 }],
  unlinked_actors: { ...zero, commits: 1 },
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function mockApi({
  detail = {},
  list = () => json({ items, page: 1, size: 50, total: items.length }),
  stats = () => json(emptyStats),
}: { detail?: Partial<ProjectDetail>; list?: (url: URL) => Response; stats?: (url: URL) => Response } = {}) {
  const calls: URL[] = []
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(String(input), 'http://localhost')
    calls.push(url)
    if (url.pathname === '/api/me') return json(student)
    if (url.pathname === '/api/projects/12') return json({ ...project, ...detail })
    if (url.pathname === activitiesPath) return list(url)
    if (url.pathname === statsPath) return stats(url)
    return json({ error: 'not_found', message: '없음' }, 404)
  })
  return (path = activitiesPath) => calls.filter((url) => url.pathname === path)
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
  it('전체 기간 요약과 주간 차트, 이름순 팀원별 수, 집계 안내를 보인다', async () => {
    const calls = mockApi({ stats: () => json(projectStats) })
    renderAt('/projects/12/activity')

    const summary = within(await screen.findByLabelText('활동 요약', {}, { timeout: 3000 }))
    expect(summary.getAllByRole('term').map((term) => term.textContent))
      .toEqual(['커밋', 'PR', '이슈', '열린 PR', '병합 PR', '마지막 활동일'])
    expect(summary.getAllByRole('definition').map((value) => value.textContent))
      .toEqual(['1', '1', '1', '0', '1', '2026. 11. 7.'])
    expect(calls(statsPath)[0].search).toBe('')
    expect(screen.getByRole('region', { name: '주간 활동 추이' })).toBeTruthy()

    const table = within(screen.getByRole('table', { name: '팀원별 활동' }))
    expect(table.getAllByRole('columnheader').map((cell) => cell.textContent))
      .toEqual(['이름', 'PR', '리뷰', '이슈', '커밋'])
    const rows = table.getAllByRole('row').slice(1)
    expect(rows.map((row) => within(row).getByRole('rowheader').textContent))
      .toEqual(['김철수', '홍길동', '미연결 작성자'])
    expect(rows.map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent)))
      .toEqual([['0', '0', '0', '0'], ['1', '1', '1', '0'], ['0', '0', '0', '1']])
    const guide = within(screen.getByRole('region', { name: '집계 안내' }))
    expect(guide.getByText(/참고자료.*모든 브랜치.*작업 커밋과 병합 커밋/)).toBeTruthy()
  })

  it('기간을 바꾸면 통계만 다시 조회하고 두 날짜를 지우면 전체 기간으로 돌아간다', async () => {
    const calls = mockApi({
      stats: (url) => {
        if (!url.search) return json(projectStats)
        const weekly = url.searchParams.has('from') ? [{ ...zero, week_start: '2026-10-26', merged_pull_requests: 0 }] : []
        return json({ ...emptyStats, weekly })
      },
    })
    renderAt('/projects/12/activity')

    const recent = within(await screen.findByRole('region', { name: '최근 활동' }))
    const initialRecentCalls = calls().length
    const start = screen.getByRole('textbox', { name: '시작일' })
    const end = screen.getByRole('textbox', { name: '종료일' })
    expect((start as HTMLInputElement).value).toBe('')
    expect((end as HTMLInputElement).value).toBe('')
    await userEvent.type(end, '2026-11-01')
    await userEvent.tab()
    expect(await screen.findByText('이 기간에 집계된 주간 활동이 없습니다.')).toBeTruthy()

    await userEvent.type(start, '2026-10-26')
    await userEvent.tab()

    await waitFor(() => expect(calls(statsPath).at(-1)?.search).toBe('?from=2026-10-26&to=2026-11-01'))
    await screen.findByRole('region', { name: '주간 활동 추이' })
    expect(screen.queryByText('이 기간에 집계된 주간 활동이 없습니다.')).toBeNull()
    expect(within(screen.getByLabelText('활동 요약')).getByText('없음')).toBeTruthy()
    expect(recent.getByRole('link', { name: '저장소 목록 화면 추가' })).toBeTruthy()
    expect(calls()).toHaveLength(initialRecentCalls)

    await userEvent.click(screen.getByRole('button', { name: '시작일 지우기' }))
    await userEvent.click(screen.getByRole('button', { name: '종료일 지우기' }))
    await waitFor(() => expect(calls(statsPath).at(-1)?.search).toBe(''))
    expect(await screen.findByText('2026. 11. 7.')).toBeTruthy()
    expect(calls()).toHaveLength(initialRecentCalls)
  })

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
    const calls = mockApi()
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
    expect(calls(statsPath)).toHaveLength(0)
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
