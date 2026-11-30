import { createContext, useContext } from 'react'

/**
 * 상단 메뉴의 선택 표시를 주소 대신 정한다. 값은 메뉴 주소이고, null이면 주소로 정한다.
 * 다른 팀 학생이 공개 프로젝트를 볼 때 `/projects/:id` 주소여도 둘러보기를 선택한 것으로 표시하는 데 쓴다.
 */
export const ActiveMenuContext = createContext<(path: string | null) => void>(() => {})

export function useSetActiveMenu() {
  return useContext(ActiveMenuContext)
}
