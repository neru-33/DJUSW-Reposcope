import { Suspense, type ComponentType } from 'react'
import { createBrowserRouter, type RouteObject } from 'react-router'
import { RequireAccess } from './auth/RequireAccess'
import { PageLoader } from './components/states'
import { config } from './config'
import { AppLayout } from './layout/AppLayout'
import { Root } from './layout/Root'
import { ErrorPage } from './pages/ErrorPage'
import { ExplorePage } from './pages/ExplorePage'
import { JoinProjectPage } from './pages/JoinProjectPage'
import { ProjectCreatePage, ProjectSettingsPage } from './pages/lazyPages'
import { MyProjectsPage } from './pages/MyProjectsPage'
import { OperatorLoginPage } from './pages/OperatorLoginPage'
import { OperatorSetupPage } from './pages/OperatorSetupPage'
import { ProjectDeliverablesPage } from './pages/ProjectDeliverablesPage'
import { ProjectLayout, type ProjectTab } from './pages/ProjectLayout'
import { ProjectMembersPage } from './pages/ProjectMembersPage'
import { ProjectOverviewPage } from './pages/ProjectOverviewPage'
import { ProjectReposPage } from './pages/ProjectReposPage'
import { ScreenPage } from './pages/ScreenPage'
import { SignupPage } from './pages/SignupPage'
import { StartPage } from './pages/StartPage'
import { screens } from './screens'

/** 만든 화면. 없는 화면은 임시 화면(ScreenPage)을 보여 준다. */
const pages: Partial<Record<string, ComponentType>> = {
  'V-1': StartPage,
  'V-2': SignupPage,
  'V-3': MyProjectsPage,
  'V-4': ProjectCreatePage,
  'V-5': JoinProjectPage,
  'V-6': ProjectOverviewPage,
  'V-9': ProjectMembersPage,
  'V-10': ProjectDeliverablesPage,
  'V-11': ProjectReposPage,
  'V-12': ProjectSettingsPage,
  'V-13': OperatorLoginPage,
  'V-14': OperatorSetupPage,
  'V-19': ExplorePage,
}

/** 아직 만들지 않은 프로젝트 안 화면의 탭. 임시 화면도 프로젝트 틀 안에 둔다. */
const projectTabs: Partial<Record<string, ProjectTab>> = {
  'V-7': 'activity',
  'V-8': 'activity',
}

const screenRoutes: RouteObject[] = screens.map((screen) => {
  const Page = pages[screen.code]
  const tab = projectTabs[screen.code]
  const placeholder = tab ? (
    <ProjectLayout tab={tab}>{() => <ScreenPage screen={screen} />}</ProjectLayout>
  ) : (
    <ScreenPage screen={screen} />
  )
  const element = (
    <RequireAccess access={screen.access}>
      {Page ? (
        <Suspense fallback={<PageLoader />}>
          <Page />
        </Suspense>
      ) : (
        placeholder
      )}
    </RequireAccess>
  )
  return screen.path === '/' ? { index: true, element } : { path: screen.path.slice(1), element }
})

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <Root />,
    errorElement: <ErrorPage kind="unknown" />,
    children: [
      {
        element: <AppLayout />,
        children: [
          {
            errorElement: <ErrorPage kind="unknown" />,
            children: [...screenRoutes, { path: '*', element: <ErrorPage kind="not_found" /> }],
          },
        ],
      },
    ],
  },
]

export const router = createBrowserRouter(routes, { basename: config.routerBasename })
