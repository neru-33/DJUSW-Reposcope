import '@mantine/core/styles.css'
import '@mantine/dates/styles.css'
import '@mantine/notifications/styles.css'
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './index.css'
import { MantineProvider } from '@mantine/core'
import { DatesProvider } from '@mantine/dates'
import { Notifications } from '@mantine/notifications'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'dayjs/locale/ko'
import { RouterProvider } from 'react-router'
import { router } from './router'
import { cssVariablesResolver, theme } from './theme'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MantineProvider theme={theme} cssVariablesResolver={cssVariablesResolver} forceColorScheme="light">
      {/* 날짜 입력은 한국어, 월요일 시작이다. 기준: docs/ui-guide.md 1장 */}
      <DatesProvider settings={{ locale: 'ko', firstDayOfWeek: 1 }}>
        <Notifications position="bottom-center" />
        <RouterProvider router={router} />
      </DatesProvider>
    </MantineProvider>
  </StrictMode>,
)
