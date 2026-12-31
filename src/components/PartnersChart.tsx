import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

export interface PartnerChartRow {
  name: string
  share: number
  capital: number
  profit: number
  previous: number
}

export interface TrendRow {
  label: string
  sales: number
  gross: number
  net: number
}

const COLORS = ['#22d3ee', '#f59e0b', '#a78bfa', '#34d399', '#f472b6', '#60a5fa']
const tooltip = { background: '#10151c', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 16, color: '#f1f5f9' }

export function PartnersChart({ rows, trend, money, canSplit }: { rows: PartnerChartRow[]; trend: TrendRow[]; money: (value: number) => string; canSplit: boolean }) {
  const slices = rows.filter((row) => row.share > 0)
  const fmt = (value: unknown) => money(Number(value ?? 0))
  return (
    <section className="glass rounded-3xl p-5" aria-label="Gráfica de socios">
      <h3 className="text-lg font-semibold">Gráficas comparativas</h3>
      <p className="mt-1 text-sm text-slate-400">Participación, capital y utilidad de cada socio frente al periodo anterior.</p>
      {rows.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-dashed border-white/10 p-8 text-center text-sm text-slate-400">Activa al menos un socio para ver la gráfica.</p>
      ) : (
        <div className="mt-4 grid gap-4 lg:grid-cols-[0.75fr_1.25fr]">
          <div className="min-w-0 rounded-2xl bg-white/5 p-3">
            <p className="text-sm font-medium">Porcentaje de participación</p>
            {slices.length === 0 ? <p className="grid h-60 place-items-center text-sm text-slate-400">Sin participación definida.</p> : (
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={slices} dataKey="share" nameKey="name" innerRadius="58%" outerRadius="86%" paddingAngle={3} stroke="none" isAnimationActive={false}>
                      {slices.map((row) => <Cell key={row.name} fill={COLORS[rows.indexOf(row) % COLORS.length]} />)}
                    </Pie>
                    <Tooltip contentStyle={tooltip} itemStyle={{ color: '#f1f5f9' }} formatter={(value) => `${value}%`} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
            <ul className="flex flex-wrap justify-center gap-3 text-xs">
              {rows.map((row, index) => (
                <li key={row.name} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: COLORS[index % COLORS.length] }} />{row.name} · {row.share}%</li>
              ))}
            </ul>
          </div>
          <div className="min-w-0 rounded-2xl bg-white/5 p-3">
            <p className="text-sm font-medium">Capital y utilidad por socio</p>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={rows} margin={{ left: 4, right: 8, top: 12 }}>
                  <CartesianGrid stroke="rgba(148,163,184,0.2)" vertical={false} />
                  <XAxis dataKey="name" stroke="#94a3b8" fontSize={12} />
                  <YAxis stroke="#94a3b8" fontSize={11} width={60} />
                  <Tooltip contentStyle={tooltip} cursor={{ fill: 'rgba(148,163,184,0.1)' }} formatter={fmt} />
                  <Legend />
                  <Bar dataKey="capital" name="Capital aportado" fill="#22d3ee" radius={[6, 6, 0, 0]} maxBarSize={44} isAnimationActive={false} />
                  <Bar dataKey="previous" name="Utilidad periodo anterior" fill="#94a3b8" radius={[6, 6, 0, 0]} maxBarSize={44} isAnimationActive={false} />
                  <Bar dataKey="profit" name="Utilidad actual" fill="#34d399" radius={[6, 6, 0, 0]} maxBarSize={44} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            {!canSplit ? <p className="text-xs text-orange-300">Completa el reparto para calcular la utilidad de cada socio.</p> : null}
          </div>
          <div className="min-w-0 rounded-2xl bg-white/5 p-3 lg:col-span-2">
            <p className="text-sm font-medium">Evolución de ventas y utilidad · últimos 6 meses</p>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trend} margin={{ left: 4, right: 12, top: 12 }}>
                  <defs>
                    <linearGradient id="partnerSales" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#22d3ee" stopOpacity={0.35} /><stop offset="100%" stopColor="#22d3ee" stopOpacity={0} /></linearGradient>
                    <linearGradient id="partnerNet" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#34d399" stopOpacity={0.35} /><stop offset="100%" stopColor="#34d399" stopOpacity={0} /></linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(148,163,184,0.2)" vertical={false} />
                  <XAxis dataKey="label" stroke="#94a3b8" fontSize={12} />
                  <YAxis stroke="#94a3b8" fontSize={11} width={60} />
                  <Tooltip contentStyle={tooltip} formatter={fmt} />
                  <Legend />
                  <Area type="monotone" dataKey="sales" name="Ventas" stroke="#22d3ee" fill="url(#partnerSales)" strokeWidth={2} isAnimationActive={false} />
                  <Area type="monotone" dataKey="gross" name="Utilidad bruta" stroke="#a78bfa" fill="transparent" strokeWidth={2} isAnimationActive={false} />
                  <Area type="monotone" dataKey="net" name="Utilidad neta" stroke="#34d399" fill="url(#partnerNet)" strokeWidth={2} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
