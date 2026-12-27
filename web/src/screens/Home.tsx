import { useApp } from '../lib/app.js'
import { freeMoneyTitle, moneyBlocks } from '../lib/moneyBlocks.js'
import { linkTo } from '../lib/useRoute.js'
import { Icon } from '../ui/Icon.js'
import { MoneyMap } from '../ui/MoneyMap.js'
import { Title } from '../ui/Title.js'

export function Home() {
  const { ledger } = useApp().data
  return (
    <>
      <div className="title-row">
        <Title>{freeMoneyTitle(ledger)}</Title>
        <a {...linkTo('/settings')} className="icon-link phone-only" aria-label="Settings">
          <Icon name="settings" />
        </a>
      </div>
      <MoneyMap {...moneyBlocks(ledger)} />
    </>
  )
}
