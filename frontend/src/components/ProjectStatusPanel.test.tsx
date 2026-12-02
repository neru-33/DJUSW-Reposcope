import { MantineProvider } from '@mantine/core'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectDetail } from '../api/projects'
import { theme } from '../theme'
import { ProjectStatusPanel } from './ProjectStatusPanel'

const fetchMock = vi.fn<typeof fetch>()

const project: ProjectDetail = {
  id: 12,
  name: 'RepoScope',
  team_name: null,
  description: null,
  starts_on: null,
  ends_on: null,
  status: 'DEVELOPMENT',
  visibility: 'TEAM',
  my_role: 'LEADER',
  archived: false,
  can_edit: true,
  created_at: '2026-10-20T01:00:00Z',
  members: [],
  repos: [],
}

function renderPanel(canEdit: boolean, onChanged = vi.fn()) {
  render(
    <MantineProvider theme={theme}>
      <ProjectStatusPanel project={project} canEdit={canEdit} onChanged={onChanged} />
    </MantineProvider>,
  )
  return onChanged
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

describe('V-6 진행 상태', () => {
  it('새 상태와 메모를 보내고 프로젝트를 다시 불러온다', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    const onChanged = renderPanel(true)

    await userEvent.click(screen.getByRole('button', { name: '상태 변경' }))
    await userEvent.click(await screen.findByRole('radio', { name: '기획' }))
    await userEvent.type(screen.getByRole('textbox', { name: '메모' }), ' 범위 조정 ')
    await userEvent.click(screen.getByRole('button', { name: '변경' }))

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toContain('/api/projects/12/status')
    expect(JSON.parse(String(init?.body))).toEqual({ status: 'PLANNING', memo: '범위 조정' })
  })

  it('수정 권한이 없으면 변경 버튼 없이 이력만 보여 준다', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          items: [
            {
              id: 2,
              from_status: 'PLANNING',
              to_status: 'DEVELOPMENT',
              changed_by_name: '홍길동',
              memo: '구현 시작',
              changed_at: '2026-11-07T01:23:45Z',
            },
          ],
          page: 1,
          size: 50,
          total: 1,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    renderPanel(false)

    expect(screen.queryByRole('button', { name: '상태 변경' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '상태 이력 보기' }))

    expect(await screen.findByText('기획 → 개발')).toBeTruthy()
    expect(screen.getByText('구현 시작')).toBeTruthy()
  })
})
