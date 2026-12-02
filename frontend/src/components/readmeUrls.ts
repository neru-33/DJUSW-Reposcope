export interface ReadmeSource {
  /** `소유자/저장소` */
  repoFullName: string
  isPrivate: boolean
  /** 저장소 안 README 경로. 상대 경로의 기준은 이 파일이 있는 폴더다. */
  path: string
}

const ABSOLUTE = /^[a-z][a-z0-9+.-]*:|^\/\//i

/** 상대 경로를 저장소 루트 기준 경로로 바꾼다. `/`로 시작하면 저장소 루트 기준이다. */
export function resolveRepoPath(readmePath: string, target: string): string {
  const folder = readmePath.includes('/') ? readmePath.slice(0, readmePath.lastIndexOf('/') + 1) : ''
  const base = new URL(`https://repo.invalid/${folder}`)
  const url = new URL(target, base)
  return safeDecode(url.pathname.slice(1)) + url.search + url.hash
}

/** `%`가 잘못 쓰인 경로는 그대로 둔다. */
function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function encodePath(path: string): string {
  const [pathname, rest = ''] = path.split(/(?=[?#])/, 2)
  return pathname.split('/').map(encodeURIComponent).join('/') + rest
}

/**
 * README의 이미지 주소. 기준: docs/feature-spec.md R-3
 * 비공개 저장소는 이미지를 표시하지 않으므로 null이다. 공개 저장소의 상대 경로는 GitHub 원본 파일 주소로 바꾼다.
 */
export function readmeImageUrl(source: ReadmeSource, src: string | undefined): string | null {
  if (!src || source.isPrivate) return null
  if (ABSOLUTE.test(src)) return src
  return `https://raw.githubusercontent.com/${source.repoFullName}/HEAD/${encodePath(resolveRepoPath(source.path, src))}`
}

/** README의 링크 주소. 상대 경로는 저장소 공개 여부와 관계없이 GitHub 파일 주소로 바꾼다. */
export function readmeLinkUrl(source: ReadmeSource, href: string | undefined): string | undefined {
  if (!href || href.startsWith('#') || ABSOLUTE.test(href)) return href
  return `https://github.com/${source.repoFullName}/blob/HEAD/${encodePath(resolveRepoPath(source.path, href))}`
}

/**
 * rehype-sanitize가 제목 id 앞에 `user-content-`를 붙이므로,
 * README 안의 `#제목` 링크도 같은 접두사를 붙인다.
 */
export function readmeAnchorHref(href: string | undefined): string | undefined {
  if (!href?.startsWith('#') || href.startsWith('#user-content-')) return href
  return `#user-content-${href.slice(1)}`
}
