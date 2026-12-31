import { useSearchParams } from 'react-router-dom'
import { AccountTabs, type AccountTab } from '../components/AccountTabs'

export function ProfilePage() {
  const [params, setParams] = useSearchParams()
  const wanted = params.get('tab')
  const tab: AccountTab = wanted === 'nominas' || wanted === 'descanso' ? wanted : 'perfil'
  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Cuenta</p>
        <h2 className="mt-1 text-3xl font-semibold">Mi cuenta</h2>
      </div>
      <section className="glass w-full rounded-3xl p-5">
        <AccountTabs wide tab={tab} onTab={(next) => setParams(next === 'perfil' ? {} : { tab: next }, { replace: true })} />
      </section>
    </div>
  )
}
