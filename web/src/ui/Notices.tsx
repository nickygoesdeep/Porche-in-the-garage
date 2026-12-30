import { useContext } from 'react'
import { NoticeContext } from '../lib/notices.js'

/** Each screen draws its own, so `App` has one that lasts, which is what screen readers read out. */
export const Notices = () => (
  <div className="notices">{useContext(NoticeContext)}</div>
)
