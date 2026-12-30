import { createContext, type ReactNode } from 'react'

/** What the app itself has to say, drawn by each screen under its title. */
export const NoticeContext = createContext<ReactNode>(null)
