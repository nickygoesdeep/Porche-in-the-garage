import { APP_NAME } from '../../../core/src/config.js'

/** The app's name at the top of a page that has no menu. */
export const BrandTop = () => (
  <header className="brand-top">
    <p className="brand">{APP_NAME}</p>
  </header>
)
