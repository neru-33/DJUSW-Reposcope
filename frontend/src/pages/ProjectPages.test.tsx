import { MantineProvider } from '@mantine/core'
import { DatesProvider } from '@mantine/dates'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Deliverable, ProjectDetail, ProjectSummary, TeamMember } from '../api/projects'
import type { Me } from '../api/types'
import { routes } from '../router'
import { theme } from '../theme'

const fetchMock = vi.fn<typeof fetch>()
const weeklyActivity = [0, 2, 5, 8, 6, 0, 11, 14, 17, 21, 18, 24, 19, 26, 31, 22]

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const student: Me = {
  user: { id: 7, github_id: 1234567, login: 'student-a', role: 'STUDENT', name: '홍길동' },
  auth: 'github',
  csrf_token: 'token',
  consent_required: false,
  profile_required: false,
}

function summary(overrides: Partial<ProjectSummary>): ProjectSummary {
  return {
    id: 12,
    name: 'RepoScope',
    team_name: '이클립스',
    description: '캡스톤 프로젝트 운영 서비스',
    status: 'DEVELOPMENT',
    visibility: 'STUDENTS',
    my_role: 'LEADER',
    leader_name: '홍길동',
    member_count: 4,
    last_activity_at: null,
    weekly_activity: [],
    archived: false,
    ...overrides,
  }
}

function detail(overrides: Partial<ProjectDetail> = {}): ProjectDetail {
  return {
    id: 12,
    name: 'RepoScope',
    team_name: '이클립스',
    description: '캡스톤 프로젝트 운영 서비스',
    starts_on: '2026-10-12',
    ends_on: '2026-11-30',
    status: 'DEVELOPMENT',
    visibility: 'TEAM',
    my_role: 'LEADER',
    archived: false,
    can_edit: true,
    created_at: '2026-10-20T01:00:00Z',
    members: [{ user_id: 7, name: '홍길동', login: 'student-a', github_id: 1234567, role: 'LEADER' }],
    repos: [
      { repo_id: 1, full_name: 'team/web', is_private: false, is_primary: true, collect_status: 'COLLECTING' },
      { repo_id: 2, full_name: 'team/api', is_private: true, is_primary: false, collect_status: 'COLLECTING' },
    ],
    ...overrides,
  }
}

type Handler = (path: string, init: RequestInit | undefined, url: URL) => Response | undefined

/** `/api/me`는 학생으로 답하고, 나머지는 handler가 답한다. 요청은 `calls`에 남긴다. */
function mockApi(handler: Handler) {
  const calls: { method: string; path: string; body: unknown; url: URL }[] = []
  fetchMock.mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://localhost')
    const method = init?.method ?? 'GET'
    calls.push({ method, path: url.pathname, body: init?.body ? JSON.parse(String(init.body)) : undefined, url })
    if (url.pathname === '/api/me') return json(student)
    return handler(url.pathname, init, url) ?? json({ error: 'not_found', message: '없음' }, 404)
  })
  return calls
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <MantineProvider theme={theme}>
      <DatesProvider settings={{ locale: 'ko', firstDayOfWeek: 1 }}>
        <RouterProvider router={router} />
      </DatesProvider>
    </MantineProvider>,
  )
  return router
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

describe('V-3 내 프로젝트', () => {
  it('카드에 표시 항목을 보이고, 진행 중·완료·보관을 나눈다', async () => {
    mockApi((path) =>
      path === '/api/projects'
        ? json({
            items: [
              summary({ id: 1, name: '진행 프로젝트', member_count: 3, weekly_activity: weeklyActivity }),
              summary({ id: 2, name: '완료 프로젝트', status: 'DONE', my_role: 'MEMBER' }),
              summary({ id: 3, name: '보관 프로젝트', archived: true }),
            ],
            page: 1,
            size: 50,
            total: 3,
          })
        : undefined,
    )
    renderAt('/projects')

    const card = (await screen.findByText('진행 프로젝트')).closest('a')!
    expect(card.getAttribute('href')).toBe('/projects/1')
    expect(within(card).getByText('이클립스')).toBeTruthy()
    expect(within(card).getByText('캡스톤 프로젝트 운영 서비스')).toBeTruthy()
    expect(within(card).getByText('팀장')).toBeTruthy()
    expect(within(card).getByText('3명')).toBeTruthy()
    const strip = within(card).getByRole('img', { name: '최근 16주 활동 224건, 이번 주 22건' })
    expect(strip.children).toHaveLength(16)
    expect(strip.lastElementChild?.classList.contains('now')).toBe(true)
    expect((strip.children[14] as HTMLElement).style.height).toBe('100%')
    expect(screen.queryByText('완료 프로젝트')).toBeNull()

    await userEvent.click(screen.getByText('보관 1'))
    expect(await screen.findByText('보관 프로젝트')).toBeTruthy()
    expect(screen.queryByText('진행 프로젝트')).toBeNull()
  })

  it('프로젝트가 없으면 등록과 초대 코드 입력을 안내한다', async () => {
    mockApi((path) => (path === '/api/projects' ? json({ items: [], page: 1, size: 50, total: 0 }) : undefined))
    renderAt('/projects')

    expect(await screen.findByText(/참여한 프로젝트가 없습니다/)).toBeTruthy()
    expect(screen.getAllByRole('link', { name: '프로젝트 등록' }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: '초대 코드 입력' }).length).toBeGreaterThan(0)
  })
})

describe('V-19 둘러보기', () => {
  it('줄 목록에 표시 항목을 보이고, 진행 단계와 정렬을 조회 조건으로 보낸다', async () => {
    const calls = mockApi((path) =>
      path === '/api/projects/public'
        ? json({ items: [summary({ my_role: undefined, is_member: true, weekly_activity: weeklyActivity })], page: 1, size: 50, total: 1 })
        : undefined,
    )
    renderAt('/explore')

    const row = (await screen.findByRole('list')).querySelector('a')!
    expect(row.getAttribute('href')).toBe('/projects/12')
    expect(within(row).getByText('이클립스, 팀장 홍길동, 팀원 4명')).toBeTruthy()
    expect(within(row).getByText('내 프로젝트')).toBeTruthy()
    expect(within(row).getByText('개발')).toBeTruthy()
    expect(within(row).getByRole('img', { name: '최근 16주 활동 224건, 이번 주 22건' }).children).toHaveLength(16)

    await userEvent.click(screen.getByRole('radio', { name: '검증' }))
    await userEvent.click(screen.getByRole('radio', { name: '이름순' }))
    await waitFor(() => {
      const last = calls.filter((c) => c.path === '/api/projects/public').at(-1)!
      expect(last.url.searchParams.get('status')).toBe('VERIFICATION')
      expect(last.url.searchParams.get('sort')).toBe('name')
    })
  })

  it('공개된 프로젝트가 없으면 안내한다', async () => {
    mockApi((path) => (path === '/api/projects/public' ? json({ items: [], page: 1, size: 50, total: 0 }) : undefined))
    renderAt('/explore')

    expect(await screen.findByText('아직 공개된 프로젝트가 없습니다.')).toBeTruthy()
  })
})

describe('V-4 프로젝트 등록', () => {
  it('학생 모두를 고르면 공개 안내를 보이고, 등록하면 개요로 이동한다', async () => {
    const calls = mockApi((path, init) => {
      if (path === '/api/projects' && init?.method === 'POST') return json(detail({ id: 30 }), 201)
      if (path === '/api/projects/30') return json(detail({ id: 30 }))
      if (path === '/api/projects/30/readme') return json({ available: false, reason: 'NO_PRIMARY_REPO' })
      if (path === '/api/projects/30/deliverables') return json({ items: [], page: 1, size: 50, total: 0 })
      return undefined
    })
    const router = renderAt('/projects/new')

    await userEvent.type(await screen.findByRole('textbox', { name: /프로젝트 이름/ }), ' 새 프로젝트 ')
    expect(screen.queryByRole('note', { name: '공개 안내' })).toBeNull()
    await userEvent.click(screen.getByRole('radio', { name: '학생 모두' }))
    const notice = screen.getByRole('note', { name: '공개 안내' })
    expect(within(notice).getByText(/README가 다른 팀 학생에게 보입니다/)).toBeTruthy()

    await userEvent.click(screen.getByRole('button', { name: '프로젝트 등록' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/projects/30'))
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      name: '새 프로젝트',
      team_name: null,
      description: null,
      starts_on: null,
      ends_on: null,
      visibility: 'STUDENTS',
    })
  })

  it('이름이 없으면 입력란 아래에 고칠 내용을 보이고 보내지 않는다', async () => {
    const calls = mockApi(() => undefined)
    renderAt('/projects/new')

    await userEvent.click(await screen.findByRole('button', { name: '프로젝트 등록' }))

    expect(await screen.findByText('프로젝트 이름을 1~100자로 입력하세요.')).toBeTruthy()
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
  })
})

describe('V-6 프로젝트 개요', () => {
  it('대표 저장소 README를 표시한다', async () => {
    mockApi((path) => {
      if (path === '/api/projects/12') return json(detail())
      if (path === '/api/projects/12/readme') {
        return json({
          available: true,
          repo_full_name: 'team/web',
          is_private: false,
          path: 'README.md',
          html_url: 'https://github.com/team/web#readme',
          markdown: '# 안녕하세요\n\n![화면](docs/screen.png)\n\n<script>alert(1)</script>',
        })
      }
      if (path === '/api/projects/12/deliverables') return json({ items: [], page: 1, size: 50, total: 0 })
      return undefined
    })
    renderAt('/projects/12')

    // README 표시 부품은 열 때 불러오므로, 전체 테스트를 함께 돌리면 1초를 넘길 수 있다.
    expect(await screen.findByRole('heading', { name: '안녕하세요' }, { timeout: 5000 })).toBeTruthy()
    expect(screen.getByRole('img', { name: '화면' }).getAttribute('src')).toBe(
      'https://raw.githubusercontent.com/team/web/HEAD/docs/screen.png',
    )
    expect(document.querySelector('.markdown script')).toBeNull()
  })

  it('README가 없으면 설명과 안내를 표시한다', async () => {
    mockApi((path) => {
      if (path === '/api/projects/12') return json(detail())
      if (path === '/api/projects/12/readme') return json({ available: false, reason: 'NOT_FOUND' })
      if (path === '/api/projects/12/deliverables') return json({ items: [], page: 1, size: 50, total: 0 })
      return undefined
    })
    renderAt('/projects/12')

    expect(await screen.findByText(/README가 없거나 아직 가져오지 않았습니다/)).toBeTruthy()
    expect(screen.getAllByText('캡스톤 프로젝트 운영 서비스').length).toBeGreaterThan(0)
  })

  it('다른 팀 학생에게는 개요와 활동 탭만 보이고 최근 결과물을 숨긴다', async () => {
    const calls = mockApi((path) => {
      if (path === '/api/projects/12') return json(detail({ my_role: null, can_edit: false, visibility: 'STUDENTS' }))
      if (path === '/api/projects/12/readme') return json({ available: false, reason: 'NOT_FOUND' })
      return undefined
    })
    renderAt('/projects/12')

    await screen.findByRole('tab', { name: '개요' })
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['개요', '활동'])
    expect(screen.queryByText('최근 결과물')).toBeNull()
    expect(screen.getAllByRole('link', { name: '둘러보기' }).some((a) => !a.closest('nav'))).toBe(true)
    expect(calls.some((c) => c.path.endsWith('/deliverables'))).toBe(false)
    const nav = screen.getByRole('navigation', { name: '주 메뉴' })
    await waitFor(() => expect(within(nav).getByRole('link', { name: '둘러보기' }).className).toBe('active'))
    expect(within(nav).getByRole('link', { name: '내 프로젝트' }).className).toBe('')
  })
})

describe('V-5 초대 코드 입력', () => {
  const code = 'aB3dEf5gHi7jKl9mNo_PqQ'

  it('초대 코드의 앞뒤 공백을 빼고 보내며, 참여한 프로젝트 개요로 이동한다', async () => {
    const calls = mockApi((path) => {
      if (path === '/api/invites/accept') return json({ project_id: 12 })
      if (path === '/api/projects/12') return json(detail({ my_role: 'MEMBER', can_edit: false }))
      return undefined
    })
    const router = renderAt('/join')
    await userEvent.type(await screen.findByRole('textbox', { name: '초대 코드' }), ` ${code} `)
    await userEvent.click(screen.getByRole('button', { name: '프로젝트 참여' }))

    expect(await screen.findByRole('tab', { name: '개요', selected: true })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/projects/12')
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ code })
  })

  it('형식이 틀린 코드는 전송하지 않고 만료된 코드는 입력란에 안내한다', async () => {
    const calls = mockApi((path) =>
      path === '/api/invites/accept' ? json({ error: 'invalid_invite' }, 409) : undefined,
    )
    const router = renderAt('/join')
    const input = await screen.findByRole('textbox', { name: '초대 코드' })
    const submit = screen.getByRole('button', { name: '프로젝트 참여' })
    await userEvent.type(input, 'short')
    await userEvent.click(submit)
    expect(await screen.findByText(/22자 초대 코드를 입력하세요/)).toBeTruthy()
    expect(calls.some((call) => call.path === '/api/invites/accept')).toBe(false)

    await userEvent.clear(input)
    await userEvent.type(input, code)
    await userEvent.click(submit)
    expect(await screen.findByText(/팀장에게 최신 코드를 요청하세요/)).toBeTruthy()
    expect(router.state.location.pathname).toBe('/join')
  })
})

describe('V-9 팀원', () => {
  const member: TeamMember = {
    user_id: 8,
    name: '이팀원',
    student_id: '20260008',
    login: 'test-member',
    role: 'MEMBER',
    joined_at: '2026-10-23T01:00:00Z',
  }

  it('팀장은 코드를 발급하고 역할을 변경하며, 확인한 뒤 팀원을 제외할 수 있다', async () => {
    let items = [member]
    const code = 'aB3dEf5gHi7jKl9mNo_PqQ'
    const calls = mockApi((path, init) => {
      if (path === '/api/projects/12') return json(detail())
      if (path === '/api/projects/12/members') return json({ items, page: 1, size: 50, total: items.length })
      if (path === '/api/projects/12/invites') return json({ code, expires_at: '2026-12-09T01:00:00Z' }, 201)
      if (path === '/api/projects/12/members/8' && init?.method === 'PATCH') {
        items = [{ ...member, role: 'LEADER' }]
        return json({ user_id: 8, role: 'LEADER' })
      }
      if (path === '/api/projects/12/members/8' && init?.method === 'DELETE') {
        items = []
        return new Response(null, { status: 204 })
      }
      return undefined
    })
    renderAt('/projects/12/members')

    const row = await screen.findByRole('row', { name: /이팀원.*20260008.*test-member/ })
    expect(within(row).getByRole('cell', { name: '팀원' })).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: '초대 코드 발급' }))
    expect(await screen.findByDisplayValue(code)).toBeTruthy()

    await userEvent.click(within(row).getByRole('button', { name: /역할을 팀장으로 변경/ }))
    expect(await screen.findByRole('cell', { name: '팀장' })).toBeTruthy()
    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({ role: 'LEADER' })

    await userEvent.click(screen.getByRole('button', { name: '이팀원 팀원 제외' }))
    const dialog = await screen.findByRole('dialog', { name: '팀원 제외' })
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false)
    await userEvent.click(within(dialog).getByRole('button', { name: '팀원 제외' }))
    expect(await screen.findByText(/표시할 팀원이 없습니다/)).toBeTruthy()
    expect(calls.find((call) => call.method === 'DELETE')?.path).toBe('/api/projects/12/members/8')
    expect(screen.queryByDisplayValue(code)).toBeNull()
  })

  it.each([
    { my_role: 'MEMBER', can_edit: false },
    { my_role: 'LEADER', can_edit: false, archived: true },
  ] as const)('편집할 수 없는 사용자는 목록만 본다 (%j)', async (project) => {
    mockApi((path) => {
      if (path === '/api/projects/12') return json(detail(project))
      if (path === '/api/projects/12/members') return json({ items: [member], page: 1, size: 50, total: 1 })
      return undefined
    })
    renderAt('/projects/12/members')

    expect(await screen.findByRole('cell', { name: '20260008' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /초대 코드 발급|역할을|팀원 제외/ })).toBeNull()
  })

  it('다른 팀 학생은 주소로 열어도 팀원 목록을 조회할 수 없다', async () => {
    const calls = mockApi((path) =>
      path === '/api/projects/12' ? json(detail({ my_role: null, visibility: 'STUDENTS', can_edit: false })) : undefined,
    )
    renderAt('/projects/12/members')

    expect(await screen.findByText('볼 수 있는 권한이 없습니다')).toBeTruthy()
    expect(calls.some((call) => call.path === '/api/projects/12/members')).toBe(false)
  })
})

describe('V-10 결과물', () => {
  const deliverable: Deliverable = {
    id: 10,
    kind: 'SLIDES',
    title: '최종 발표자료',
    url: 'https://example.com/slides',
    created_by_name: '시연 팀원',
    created_at: '2026-11-29T12:00:00Z',
    can_edit: true,
  }

  it('팀원에게 등록을 안내하고, HTTPS 링크를 등록하면 목록과 개요에 표시한다', async () => {
    const items: Deliverable[] = []
    const calls = mockApi((path, init) => {
      if (path === '/api/projects/12') return json(detail({ my_role: 'MEMBER', can_edit: false }))
      if (path === '/api/projects/12/readme') return json({ available: false, reason: 'NO_PRIMARY_REPO' })
      if (path !== '/api/projects/12/deliverables') return undefined
      if (init?.method === 'POST') {
        items.push({ ...deliverable, ...JSON.parse(String(init.body)) })
        return json(items[0], 201)
      }
      return json({ items, page: 1, size: 50, total: items.length })
    })
    renderAt('/projects/12/deliverables')
    expect(await screen.findByText(/결과물 등록 버튼으로 링크를 추가하세요/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: '결과물 등록' }))
    const form = within(await screen.findByRole('dialog', { name: '결과물 등록' }))
    await userEvent.click(form.getByLabelText(/종류/, { selector: 'input' }))
    await userEvent.click(await screen.findByRole('option', { name: '발표자료', hidden: true }))
    await userEvent.type(form.getByRole('textbox', { name: '제목' }), deliverable.title)
    const url = form.getByRole('textbox', { name: '링크' })
    await userEvent.type(url, 'http://example.com/slides')
    await userEvent.click(form.getByRole('button', { name: '결과물 등록' }))
    expect(await form.findByText(/https:\/\/로 시작하는/)).toBeTruthy()
    expect(calls.some((call) => call.method === 'POST')).toBe(false)

    await userEvent.clear(url)
    await userEvent.type(url, deliverable.url)
    await userEvent.click(form.getByRole('button', { name: '결과물 등록' }))
    expect(await screen.findByRole('heading', { name: deliverable.title })).toBeTruthy()
    expect(screen.getByRole('link', { name: deliverable.url }).getAttribute('href')).toBe(deliverable.url)
    expect(calls.find((call) => call.method === 'POST')?.body)
      .toEqual({ kind: 'SLIDES', title: deliverable.title, url: deliverable.url })

    await userEvent.click(screen.getByRole('tab', { name: '개요' }))
    const recent = await screen.findByRole('region', { name: '최근 결과물' })
    expect((await within(recent).findByRole('link', { name: deliverable.title })).getAttribute('href'))
      .toBe(deliverable.url)
  })

  it('수정 가능한 결과물만 관리할 수 있고, 변경된 필드만 보내며 삭제 전에 확인한다', async () => {
    let items = [deliverable, { ...deliverable, id: 11, title: '다른 팀원의 결과물', can_edit: false }]
    const calls = mockApi((path, init) => {
      if (path === '/api/projects/12') return json(detail({ my_role: 'MEMBER', can_edit: false }))
      if (path === '/api/projects/12/deliverables') return json({ items, page: 1, size: 50, total: items.length })
      if (path === '/api/projects/12/deliverables/10' && init?.method === 'PATCH') {
        items = [{ ...deliverable, ...JSON.parse(String(init.body)) }, items[1]]
        return json(items[0])
      }
      if (path === '/api/projects/12/deliverables/10' && init?.method === 'DELETE') {
        items = [items[1]]
        return new Response(null, { status: 204 })
      }
      return undefined
    })
    renderAt('/projects/12/deliverables')
    await screen.findByRole('heading', { name: '다른 팀원의 결과물' })
    expect(screen.queryByRole('button', { name: /다른 팀원의 결과물 (수정|삭제)/ })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '최종 발표자료 수정' }))
    const form = within(await screen.findByRole('dialog', { name: '결과물 수정' }))
    const title = form.getByRole('textbox', { name: '제목' })
    await userEvent.clear(title)
    await userEvent.type(title, '수정한 발표자료')
    await userEvent.click(form.getByRole('button', { name: '변경 저장' }))
    await userEvent.click(await screen.findByRole('button', { name: '수정한 발표자료 삭제' }))
    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({ title: '수정한 발표자료' })
    const confirmation = within(await screen.findByRole('dialog', { name: '결과물 삭제' }))
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false)
    await userEvent.click(confirmation.getByRole('button', { name: '결과물 삭제' }))
    await waitFor(() => expect(screen.queryByRole('heading', { name: '수정한 발표자료' })).toBeNull())
    expect(calls.find((call) => call.method === 'DELETE')?.path).toBe('/api/projects/12/deliverables/10')
  })

  it('결과물이 50개를 넘으면 V-6의 최근 결과물에 마지막 두 페이지의 최신 3개를 표시한다', async () => {
    const items = Array.from({ length: 51 }, (_, index) => ({
      ...deliverable, id: index + 1, title: `결과물 ${index + 1}`,
    }))
    mockApi((path, _init, url) => {
      if (path === '/api/projects/12') return json(detail())
      if (path === '/api/projects/12/readme') return json({ available: false, reason: 'NO_PRIMARY_REPO' })
      if (path !== '/api/projects/12/deliverables') return undefined
      const page = Number(url.searchParams.get('page'))
      return json({ items: items.slice((page - 1) * 50, page * 50), page, size: 50, total: items.length })
    })
    renderAt('/projects/12')
    const recent = within(await screen.findByRole('region', { name: '최근 결과물' }))
    await recent.findByRole('link', { name: '결과물 51' })
    expect(recent.getAllByRole('link').map((link) => link.textContent))
      .toEqual(['전체 보기', '결과물 51', '결과물 50', '결과물 49'])
  })
})

describe('V-12 프로젝트 설정', () => {
  it('바뀐 값만 보내고 대표 저장소를 바꾼다', async () => {
    const calls = mockApi((path, init) => {
      if (path === '/api/projects/12' && init?.method === 'PATCH') return json(detail({ team_name: '새 팀' }))
      if (path === '/api/projects/12') return json(detail())
      if (path === '/api/projects/12/repos/2/primary') return new Response(null, { status: 204 })
      return undefined
    })
    renderAt('/projects/12/settings')

    const team = await screen.findByRole('textbox', { name: '팀 이름' })
    await userEvent.clear(team)
    await userEvent.type(team, '새 팀')
    await userEvent.click(screen.getByLabelText('저장소', { selector: 'input' }))
    await userEvent.click(await screen.findByRole('option', { name: 'team/api', hidden: true }))
    await userEvent.click(screen.getByRole('button', { name: '저장' }))

    await waitFor(() => expect(calls.some((c) => c.path === '/api/projects/12/repos/2/primary')).toBe(true))
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ team_name: '새 팀' })
  })

  it('보관하기 전에 확인하고, 보관한 프로젝트는 읽기 전용으로 보인다', async () => {
    let archived = false
    mockApi((path, init) => {
      if (path === '/api/projects/12/archive' && init?.method === 'POST') {
        archived = true
        return new Response(null, { status: 204 })
      }
      if (path === '/api/projects/12') return json(detail({ archived, can_edit: !archived }))
      return undefined
    })
    renderAt('/projects/12/settings')

    await userEvent.click(await screen.findByRole('button', { name: '프로젝트 보관' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: '프로젝트 보관' }))

    expect(await screen.findByText('보관한 프로젝트입니다')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull()
    expect(screen.queryByRole('button', { name: '프로젝트 보관' })).toBeNull()
    expect((screen.getByRole('textbox', { name: /프로젝트 이름/ }) as HTMLInputElement).disabled).toBe(true)
  })

  it('팀장이 아닌 팀원에게는 설정 탭을 보이지 않고, 주소로 열면 권한 없음을 표시한다', async () => {
    mockApi((path) => (path === '/api/projects/12' ? json(detail({ my_role: 'MEMBER', can_edit: false })) : undefined))
    renderAt('/projects/12/settings')

    expect(await screen.findByText('볼 수 있는 권한이 없습니다')).toBeTruthy()
    expect(screen.queryByRole('tab', { name: '설정' })).toBeNull()
  })
})
