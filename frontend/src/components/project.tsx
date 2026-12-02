import { Avatar, Badge, Group, Text, Title } from '@mantine/core'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { ProjectStatus, ProjectSummary } from '../api/projects'
import { formatLastActivity, phaseOf, phases, roleLabel } from './projectFormat'

/** 단계 이름 글자색. 신호 주황은 대비를 위해 한 단계 진한 색을 쓴다. */
function phaseTextColor(status: ProjectStatus): string {
  const color = phaseOf(status).color
  return `var(--mantine-color-${color}-7)`
}

function phaseFill(status: ProjectStatus): string {
  const color = phaseOf(status).color
  return `var(--mantine-color-${color}-6)`
}

/** 기획-개발-검증-완료 네 칸 막대. 기준: docs/ui-guide.md 7장 진행 단계 표시 */
export function PhaseTrack({ status, large = false }: { status: ProjectStatus; large?: boolean }) {
  const index = phases.findIndex((p) => p.value === status)
  if (!large) {
    return (
      <div className="phase-track" role="img" aria-label={`진행 단계 ${phaseOf(status).label}`}>
        {phases.map((p, i) => (
          <span
            key={p.value}
            className={`seg${i < index ? ' passed' : ''}`}
            style={i === index ? { background: phaseFill(status) } : undefined}
          />
        ))}
      </div>
    )
  }
  return (
    <ol className="phase-track large" aria-label="진행 단계">
      {phases.map((p, i) => (
        <li
          key={p.value}
          className={`step${i < index ? ' passed' : ''}${i === index ? ' current' : ''}`}
          aria-current={i === index ? 'step' : undefined}
        >
          <span
            className={`seg${i < index ? ' passed' : ''}`}
            style={i === index ? { background: phaseFill(status) } : undefined}
          />
          <span className="label">{p.label}</span>
        </li>
      ))}
    </ol>
  )
}

export function PhaseName({ status }: { status: ProjectStatus }) {
  return (
    <span className="phase-name" style={{ color: phaseTextColor(status) }}>
      {phaseOf(status).label}
    </span>
  )
}

export function StatusBadge({ status }: { status: ProjectStatus }) {
  const phase = phaseOf(status)
  return <Badge color={phase.color}>{phase.label}</Badge>
}

const WEEKS = 16

/** 최근 16주 주간 활동 막대. 마지막 막대가 이번 주다. 기준: docs/ui-guide.md 7장 주간 활동 막대 */
export function ActivityStrip({ weekly }: { weekly: number[] }) {
  const values = weekly.length === WEEKS ? weekly : Array<number>(WEEKS).fill(0)
  const max = Math.max(...values, 1)
  const total = values.reduce((a, b) => a + b, 0)
  return (
    <div>
      <div className="activity-strip" role="img" aria-label={`최근 16주 활동 ${total}건, 이번 주 ${values[WEEKS - 1]}건`}>
        {values.map((v, i) => (
          <span
            key={i}
            className={`bar${v === 0 ? ' zero' : ''}${i === WEEKS - 1 && v > 0 ? ' now' : ''}`}
            style={{ height: v === 0 ? 2 : `${Math.max(12, (v / max) * 100)}%` }}
          />
        ))}
      </div>
      <div className="strip-caption" aria-hidden="true">
        <span>16주 전</span>
        <span>이번 주</span>
      </div>
    </div>
  )
}

/** V-3 카드. 기준: docs/screen-flow.md 5장 프로젝트 목록 */
export function ProjectCard({ project, to }: { project: ProjectSummary; to?: string }) {
  const body = (
    <>
      <div className="card-top phase-row">
        <PhaseTrack status={project.status} />
        <PhaseName status={project.status} />
      </div>
      <div className="card-body">
        <div className="name">{project.name}</div>
        {project.team_name && <div className="team">{project.team_name}</div>}
        <p className="desc">{project.description}</p>
      </div>
      <div className="card-activity">
        <ActivityStrip weekly={project.weekly_activity} />
      </div>
      <div className="card-foot">
        <span>
          내 역할 <strong>{project.my_role ? roleLabel[project.my_role] : '없음'}</strong>
        </span>
        <span>
          팀원 <strong>{project.member_count}명</strong>
        </span>
        <span>
          마지막 활동 <strong>{formatLastActivity(project.last_activity_at)}</strong>
        </span>
      </div>
    </>
  )
  if (!to) return <div className="project-card">{body}</div>
  return (
    <Link className="project-card" to={to}>
      {body}
    </Link>
  )
}

/** V-19와 V-15 줄 목록의 한 줄 */
export function ProjectRow({ project, to, view = 'explore' }: {
  project: ProjectSummary
  to: string
  view?: 'explore' | 'admin'
}) {
  const admin = view === 'admin'
  const meta = [
    admin ? null : project.team_name,
    project.leader_name || admin ? `팀장 ${project.leader_name ?? '없음'}` : null,
    `팀원 ${project.member_count}명`,
  ].filter(Boolean)
  return (
    <li>
      <Link className={admin ? 'explore-row admin-project-row' : 'explore-row'} to={to}>
        <div className="row-main">
          <div className="row-title">
            <span className="name">{project.name}</span>
            {!admin && project.is_member && <span className="mine-tag">내 프로젝트</span>}
            {admin && project.archived && <Badge color="gray" variant="outline">보관됨</Badge>}
          </div>
          <div className="row-meta">{meta.join(', ')}</div>
          {!admin && project.description && <p className="row-desc">{project.description}</p>}
        </div>
        <div className="row-phase">
          <PhaseName status={project.status} />
          <PhaseTrack status={project.status} />
        </div>
        <div className="row-activity">
          <ActivityStrip weekly={project.weekly_activity} />
        </div>
        <div className="row-last">
          <span>마지막 활동</span>
          <strong>{formatLastActivity(project.last_activity_at)}</strong>
        </div>
      </Link>
    </li>
  )
}

/** 화면 제목과 주요 버튼. 버튼은 오른쪽에 둔다. 기준: docs/ui-guide.md 6장 목록 */
export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <Group justify="space-between" align="flex-end" wrap="wrap" gap="md" mb={24}>
      <div>
        <Title order={1}>{title}</Title>
        {description && (
          <Text c="dimmed" mt={6}>
            {description}
          </Text>
        )}
      </div>
      {actions && <Group gap="sm">{actions}</Group>}
    </Group>
  )
}

/* 아이콘: GitHub Octicons (MIT) */
const icons = {
  github:
    'M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z',
  lock: 'M4 4a4 4 0 0 1 8 0v2h.25c.966 0 1.75.784 1.75 1.75v5.5A1.75 1.75 0 0 1 12.25 15h-8.5A1.75 1.75 0 0 1 2 13.25v-5.5C2 6.784 2.784 6 3.75 6H4Zm8.25 3.5h-8.5a.25.25 0 0 0-.25.25v5.5c0 .138.112.25.25.25h8.5a.25.25 0 0 0 .25-.25v-5.5a.25.25 0 0 0-.25-.25ZM10.5 6V4a2.5 2.5 0 1 0-5 0v2Z',
  external:
    'M3.75 2h3.5a.75.75 0 0 1 0 1.5h-3.5a.25.25 0 0 0-.25.25v8.5c0 .138.112.25.25.25h8.5a.25.25 0 0 0 .25-.25v-3.5a.75.75 0 0 1 1.5 0v3.5A1.75 1.75 0 0 1 12.25 14h-8.5A1.75 1.75 0 0 1 2 12.25v-8.5C2 2.784 2.784 2 3.75 2Zm6.854-1h4.146a.25.25 0 0 1 .25.25v4.146a.25.25 0 0 1-.427.177L13.03 4.03 9.28 7.78a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042l3.75-3.75-1.543-1.543A.25.25 0 0 1 10.604 1Z',
}

export function Icon({ name, size = 16 }: { name: keyof typeof icons; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d={icons[name]} />
    </svg>
  )
}

/** 저장소 상자. 공개 저장소는 GitHub로 연결하고 비공개 저장소는 이름만 표시한다. 기준: docs/ui-guide.md 7장 */
export function RepoChip({ fullName, isPrivate, primary }: { fullName: string; isPrivate: boolean; primary?: boolean }) {
  const [owner, name] = fullName.split('/')
  const content = (
    <>
      <Icon name={isPrivate ? 'lock' : 'github'} />
      <span className="repo-name">
        <span className="repo-owner">{owner}</span>
        <span className="repo-slash">/</span>
        <span className="repo-short">{name}</span>
      </span>
      {primary && <span className="repo-tag">대표</span>}
      {!isPrivate && <Icon name="external" size={12} />}
    </>
  )
  if (isPrivate) {
    return (
      <span className="repo-chip private" title={fullName} aria-label={`${fullName} 비공개 저장소`}>
        {content}
      </span>
    )
  }
  return (
    <a
      className="repo-chip"
      href={`https://github.com/${fullName}`}
      target="_blank"
      rel="noreferrer"
      title={fullName}
      aria-label={`${fullName} GitHub에서 열기`}
    >
      {content}
    </a>
  )
}

/** GitHub 프로필 사진. 사진이 없거나 불러오지 못하면 이름 글자로 대신한다. 기준: docs/ui-guide.md 7장 */
export function GitHubAvatar({ name, githubId, size = 32 }: { name: string; githubId: number | null; size?: number }) {
  return (
    <Avatar
      src={githubId ? `https://avatars.githubusercontent.com/u/${githubId}?s=64` : null}
      alt={`${name} 프로필 사진`}
      size={size}
      radius={999}
      color="brand"
      variant="light"
    >
      {name.slice(-2)}
    </Avatar>
  )
}
