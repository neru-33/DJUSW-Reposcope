import { lazy } from 'react'

/** 날짜 입력이나 차트가 있는 화면은 열 때 불러온다. */
export const ProjectCreatePage = lazy(() => import('./ProjectCreatePage').then((m) => ({ default: m.ProjectCreatePage })))
export const ProjectSettingsPage = lazy(() =>
  import('./ProjectSettingsPage').then((m) => ({ default: m.ProjectSettingsPage })),
)
export const ProjectAllActivityPage = lazy(() =>
  import('./ProjectAllActivityPage').then((m) => ({ default: m.ProjectAllActivityPage })),
)
export const ProjectActivityPage = lazy(() =>
  import('./ProjectActivityPage').then((m) => ({ default: m.ProjectActivityPage })),
)
