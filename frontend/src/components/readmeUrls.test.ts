import { describe, expect, it } from 'vitest'
import { readmeAnchorHref, readmeImageUrl, readmeLinkUrl, resolveRepoPath } from './readmeUrls'

const publicRepo = { repoFullName: 'team/web', isPrivate: false, path: 'docs/README.md' }
const privateRepo = { ...publicRepo, isPrivate: true }

describe('README 주소 바꾸기 (기능 명세 R-3)', () => {
  it('상대 경로의 기준은 README가 있는 폴더다', () => {
    expect(resolveRepoPath('docs/README.md', './img/a.png')).toBe('docs/img/a.png')
    expect(resolveRepoPath('docs/README.md', '../LICENSE')).toBe('LICENSE')
    expect(resolveRepoPath('docs/README.md', '/src/main.ts')).toBe('src/main.ts')
    expect(resolveRepoPath('README.md', 'guide.md#설치')).toBe('guide.md#%EC%84%A4%EC%B9%98')
    expect(resolveRepoPath('README.md', '100%.md')).toBe('100%.md')
  })

  it('공개 저장소의 상대 경로 이미지는 원본 파일 주소로, 절대 주소 이미지는 그대로 둔다', () => {
    expect(readmeImageUrl(publicRepo, 'img/my shot.png')).toBe(
      'https://raw.githubusercontent.com/team/web/HEAD/docs/img/my%20shot.png',
    )
    expect(readmeImageUrl(publicRepo, 'https://img.shields.io/badge.svg')).toBe('https://img.shields.io/badge.svg')
  })

  it('비공개 저장소의 이미지는 표시하지 않는다', () => {
    expect(readmeImageUrl(privateRepo, 'img/a.png')).toBeNull()
    expect(readmeImageUrl(privateRepo, 'https://img.shields.io/badge.svg')).toBeNull()
  })

  it('상대 경로 링크는 공개 여부와 관계없이 GitHub 파일 주소로 바꾼다', () => {
    expect(readmeLinkUrl(privateRepo, 'setup.md')).toBe('https://github.com/team/web/blob/HEAD/docs/setup.md')
    expect(readmeLinkUrl(publicRepo, '#usage')).toBe('#usage')
    expect(readmeLinkUrl(publicRepo, 'https://example.com')).toBe('https://example.com')
  })

  it('#제목 링크에 user-content- 접두사를 붙인다', () => {
    expect(readmeAnchorHref('#usage')).toBe('#user-content-usage')
    expect(readmeAnchorHref('#user-content-usage')).toBe('#user-content-usage')
    expect(readmeAnchorHref('https://example.com')).toBe('https://example.com')
    expect(readmeAnchorHref(undefined)).toBeUndefined()
  })
})
