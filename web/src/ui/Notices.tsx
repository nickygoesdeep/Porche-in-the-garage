import { useContext } from 'react'
import { NoticeContext } from '../lib/notices.js'

/** Always there while its screen is, even with nothing to say, so that a change in it is read out. */
export const Notices = () => (
  <div role="status" className="notices">
    {useContext(NoticeContext)}
  </div>
)
