import type { ComponentPropsWithoutRef } from 'react'
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize from 'rehype-sanitize'
import rehypeSlug from 'rehype-slug'
import remarkGfm from 'remark-gfm'
import { readmeAnchorHref, readmeImageUrl, readmeLinkUrl, type ReadmeSource } from './readmeUrls'

/**
 * 대표 저장소 README. HTML은 rehype-raw로 파싱한 뒤 rehype-sanitize 허용 목록으로 정리한다.
 * 제목 id는 rehype-slug가 만들고, rehype-sanitize가 `user-content-` 접두사를 붙인다.
 * 기준: docs/ui-guide.md 1장, docs/api-spec.md 5장 README
 */
export function Readme({ source, markdown }: { source: ReadmeSource; markdown: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw, rehypeSlug, rehypeSanitize]}
        urlTransform={defaultUrlTransform}
        components={{
          img: ({ node: _node, src, alt, ...props }: ComponentPropsWithoutRef<'img'> & { node?: unknown }) => {
            const url = readmeImageUrl(source, typeof src === 'string' ? src : undefined)
            if (!url) return alt ? <span className="readme-alt">{alt}</span> : null
            return <img {...props} src={url} alt={alt ?? ''} loading="lazy" />
          },
          a: ({ node: _node, href, children, ...props }: ComponentPropsWithoutRef<'a'> & { node?: unknown }) => {
            const url = readmeAnchorHref(readmeLinkUrl(source, href))
            const external = url !== undefined && !url.startsWith('#')
            return (
              <a {...props} href={url} {...(external ? { target: '_blank', rel: 'noreferrer' } : {})}>
                {children}
              </a>
            )
          },
        }}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  )
}
