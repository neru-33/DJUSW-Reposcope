import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Readme } from './Readme'
import type { ReadmeSource } from './readmeUrls'

const publicRepo: ReadmeSource = { repoFullName: 'team/web', isPrivate: false, path: 'docs/README.md' }
const privateRepo: ReadmeSource = { ...publicRepo, isPrivate: true }

describe('Readme HTML·앵커 (이슈 #101)', () => {
  it('허용된 HTML 태그는 남기고 script·이벤트 속성은 지운다', () => {
    const { container } = render(
      <Readme
        source={publicRepo}
        markdown={`<p align="center">로고</p>
<details><summary>더보기</summary>내용</details>
<script>alert(1)</script>
<img src="x.png" onerror="alert(1)" alt="x">`}
      />,
    )

    const centered = container.querySelector('p[align="center"]')
    expect(centered?.textContent).toBe('로고')
    expect(screen.getByText('더보기').closest('details')).toBeTruthy()
    expect(container.querySelector('script')).toBeNull()
    const img = container.querySelector('img')
    expect(img).toBeTruthy()
    expect(img?.getAttribute('onerror')).toBeNull()
  })

  it('HTML img에도 R-3 이미지 주소 규칙을 적용한다', () => {
    const { container: publicContainer } = render(
      <Readme source={publicRepo} markdown={'<img src="img/logo.png" alt="로고">'} />,
    )
    expect(publicContainer.querySelector('img')?.getAttribute('src')).toBe(
      'https://raw.githubusercontent.com/team/web/HEAD/docs/img/logo.png',
    )

    const { container: privateContainer } = render(
      <Readme source={privateRepo} markdown={'<img src="img/logo.png" alt="로고">'} />,
    )
    expect(privateContainer.querySelector('img')).toBeNull()
    expect(within(privateContainer).getByText('로고').className).toContain('readme-alt')
  })

  it('#제목 링크는 user-content- id로 이동한다', () => {
    render(
      <Readme
        source={publicRepo}
        markdown={`## Usage

[바로가기](#usage)`}
      />,
    )

    const heading = screen.getByRole('heading', { name: 'Usage' })
    expect(heading.id).toBe('user-content-usage')
    expect(screen.getByRole('link', { name: '바로가기' }).getAttribute('href')).toBe('#user-content-usage')
  })
})
