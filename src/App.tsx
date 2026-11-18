import { useEffect, useMemo, useRef, useState } from 'react'
import 'animate.css'
import { Toaster, toast } from 'sonner'
import { CheckCircle2, ExternalLink, HandCoins, History, RefreshCw, Undo2, Wallet } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { StatusModal, type StatusModalType } from '@/components/StatusModal'
import { ThemeMenu } from '@/components/ThemeMenu'
import { cn } from '@/lib/utils'
import { CALENDAR_URL, gastoUrl } from '@/lib/api'
import { gradientBtnCls, inputCls, labelCls, useTheme } from '@/lib/ui'
import {
  deshacerReembolso, diasDesde, ESTADO_CLIENTE, formatFecha, formatMoney, getPendientes, getReembolsados, hoyLocal, marcarReembolso, marcarVarios,
  totalSeleccion, validateFecha, type Gasto, type GrupoPendiente,
} from '@/lib/reembolsos'
import { MenuButton } from '@/components/MenuButton'

type Modal = { isOpen: boolean; type: StatusModalType; title: string; message: string }
const uncertainOf = (error: unknown) => error instanceof Error && 'uncertain' in error && (error as { uncertain?: boolean }).uncertain === true
const TABS = [
  { id: 'pendientes', label: 'Pendientes', icon: Wallet },
  { id: 'reembolsados', label: 'Reembolsados', icon: History },
] as const
type Tab = typeof TABS[number]['id']
const th = 'py-1.5 pr-3 font-medium text-[11px] text-slate-500'

function App() {
  const [theme, setTheme] = useTheme()
  const [organizationId, setOrganizationId] = useState<string | null>(null)
  const [statusModal, setStatusModal] = useState<Modal>({ isOpen: false, type: 'info', title: '', message: '' })
  const showError = (title: string, error: unknown) => setStatusModal({ isOpen: true, type: 'error', title: uncertainOf(error) ? 'Resultado por verificar' : title, message: error instanceof Error ? error.message : 'Error.' })
  useEffect(() => {
    const orgId = new URLSearchParams(window.location.search).get('organization_id')
    if (!orgId) setStatusModal({ isOpen: true, type: 'error', title: 'Error de Inicialización', message: 'No se detectó la organización relacionada. Es necesario incluir el parámetro "organization_id" en la URL.' })
    else setOrganizationId(orgId)
  }, [])
  const [tab, setTab] = useState<Tab>('pendientes')

  // ── Datos ──
  const [pendientes, setPendientes] = useState<GrupoPendiente[] | null>(null)
  const [hechos, setHechos] = useState<Gasto[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const load = async () => {
    if (!organizationId) return
    setLoading(true); setLoadError('')
    try {
      const [p, h] = await Promise.all([getPendientes(organizationId), getReembolsados(organizationId)])
      setPendientes(p); setHechos(h)
      setSel(s => new Set([...s].filter(id => p.some(g => g.gastos.some(x => x.id === id)))))
    } catch (e) { setLoadError(e instanceof Error ? e.message : 'No se pudieron cargar los reembolsos.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [organizationId]) // eslint-disable-line react-hooks/exhaustive-deps

  const [saving, setSaving] = useState(false)
  const busy = useRef(false)
  async function run(action: () => Promise<void>, errorTitle: string) {
    if (busy.current) return
    busy.current = true; setSaving(true)
    try { await action() } catch (error) { showError(errorTitle, error) } finally { busy.current = false; setSaving(false) }
  }

  // ── Pendientes: selección y marcado ──
  const [sel, setSel] = useState<Set<number>>(new Set())
  const [fecha, setFecha] = useState(hoyLocal())
  const fechaError = validateFecha(fecha)
  const resumen = useMemo(() => totalSeleccion(pendientes ?? [], sel), [pendientes, sel])
  const toggle = (id: number) => setSel(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const toggleGrupo = (g: GrupoPendiente) => setSel(s => {
    const n = new Set(s); const todos = g.gastos.every(x => n.has(x.id))
    g.gastos.forEach(x => { if (todos) n.delete(x.id); else n.add(x.id) }); return n
  })
  const marcar = () => run(async () => {
    if (!organizationId || !sel.size || fechaError) return
    const ids = (pendientes ?? []).flatMap(g => g.gastos.filter(x => sel.has(x.id)).map(x => x.id))
    const quien = [...new Set((pendientes ?? []).filter(g => g.gastos.some(x => sel.has(x.id))).map(g => g.abogado_nombre))].join(', ')
    if (!window.confirm(`¿Marcar ${ids.length} gasto(s) como reembolsados el ${formatFecha(fecha)}?\n\n${quien}\nTotal: ${resumen.map(r => formatMoney(r.total, r.moneda)).join(' + ')}\n\nNo cambia el cobro al cliente.`)) return
    const r = await marcarVarios(ids, id => marcarReembolso(organizationId, id, fecha))
    setSel(new Set())
    await load()
    if (!r.rechazados.length && !r.incierto) { toast.success(`${r.ok.length} reembolso(s) registrados.`); return }
    const lineas = [
      r.ok.length ? `Registrados: ${r.ok.length}.` : '',
      ...r.rechazados.map(x => `Gasto #${x.id}: ${x.error}`),
      r.incierto ? `Gasto #${r.incierto.id}: ${r.incierto.error}` : '',
      r.sinIntentar.length ? `Sin intentar (por precaución): ${r.sinIntentar.map(id => '#' + id).join(', ')}.` : '',
    ].filter(Boolean)
    setStatusModal({ isOpen: true, type: r.incierto ? 'error' : 'warning', title: r.incierto ? 'Resultado por verificar' : 'Algunos no se registraron', message: lineas.join('\n') })
  }, 'No se registraron los reembolsos')

  // ── Reembolsados ──
  const [abogado, setAbogado] = useState('')
  const abogadosHechos = useMemo(() => [...new Set((hechos ?? []).map(g => g.abogado_nombre || ''))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'es')), [hechos])
  const listaHechos = useMemo(() => (hechos ?? []).filter(g => !abogado || g.abogado_nombre === abogado)
    .sort((a, b) => (b.reembolsado_en || '').localeCompare(a.reembolsado_en || '') || b.id - a.id), [hechos, abogado])
  const deshacer = (g: Gasto) => run(async () => {
    if (!organizationId) return
    if (!window.confirm(`¿Deshacer el reembolso del gasto #${g.id} (${formatMoney(g.monto, g.moneda)}, ${g.abogado_nombre})?\n\nVuelve a quedar pendiente de reembolsar.`)) return
    await deshacerReembolso(organizationId, g.id)
    toast.success('Reembolso deshecho: el gasto vuelve a pendientes.')
    await load()
  }, 'No se deshizo el reembolso')

  function handleCancel() {
    const params = new URLSearchParams(window.location.search)
    const org = organizationId || params.get('organization_id') || ''
    try {
      const target = new URL(params.get('origin') || CALENDAR_URL)
      if (!target.searchParams.get('organization_id') && org) target.searchParams.set('organization_id', org)
      target.searchParams.set('_t', Date.now().toString())
      window.location.href = target.toString()
    } catch {
      window.location.href = `${CALENDAR_URL}?organization_id=${encodeURIComponent(org)}&_t=${Date.now()}`
    }
  }

  const totalPendiente = useMemo(() => {
    const m = new Map<string, number>()
    for (const g of pendientes ?? []) m.set(g.moneda, Math.round(((m.get(g.moneda) ?? 0) + Number(g.total)) * 100) / 100)
    return [...m.entries()]
  }, [pendientes])
  const nPend = (pendientes ?? []).reduce((s, g) => s + g.gastos.length, 0)

  return (
    <div className="min-h-screen bg-slate-50/50 p-2 sm:p-4 lg:p-8 flex justify-center items-start font-sans w-full">
      <Toaster position="top-center" richColors />
      <Card className="w-full bg-gradient-to-b from-[#F3FBFA] to-white border border-slate-200 rounded-[20px] overflow-hidden p-3 sm:p-5 lg:p-8 relative animate__animated animate__fadeIn animate__faster">
        <div className="absolute top-[-10%] left-[-10%] w-[500px] h-[500px] bg-theme-from/5 rounded-full blur-[80px] animate-blob pointer-events-none z-0"></div>
        <div className="absolute top-0 left-0 right-0 h-15 bg-gradient-to-b from-theme-light to-transparent pointer-events-none z-0"></div>

        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center mb-5 lg:mb-6 gap-0 relative z-10">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-theme-from to-theme-to flex items-center justify-center shrink-0 shadow-sm border border-black/5 text-white">
              <HandCoins className="w-7 h-7" />
            </div>
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Reembolsos a abogados</h1>
                <ThemeMenu theme={theme} setTheme={setTheme} />
                <MenuButton />
              </div>
              <p className="text-slate-500 text-sm mt-0.5">Gastos que un abogado pagó de su bolsa y lo que el despacho ya le devolvió</p>
            </div>
          </div>
          <div className="flex gap-3 mt-4 lg:mt-0 w-full lg:w-auto">
            <Button variant="outline" type="button" onClick={() => void load()} disabled={loading || !organizationId} className="flex-1 lg:flex-none h-11 sm:h-12 px-4 rounded-lg border-slate-200 text-slate-700 gap-2">
              <RefreshCw className={cn('w-4 h-4', loading && 'animate-spin')} />Actualizar
            </Button>
            <Button variant="outline" type="button" onClick={handleCancel}
              className="flex-1 lg:flex-none h-11 sm:h-12 px-6 rounded-lg border-slate-200 text-slate-700 hover:bg-slate-50 hover:text-slate-900 font-medium">
              Regresar
            </Button>
          </div>
        </div>

        <div className="relative z-10 mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1 bg-slate-50 p-1 rounded-xl border border-slate-200 w-max" role="tablist" aria-label="Secciones">
            {TABS.map(t => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
                className={cn('px-3 py-2 text-xs sm:text-sm font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-all',
                  tab === t.id ? 'bg-white text-theme-text shadow-sm border border-slate-200' : 'text-slate-500 hover:bg-theme-light border border-transparent')}>
                <t.icon className="w-4 h-4" />{t.label}
                {t.id === 'pendientes' && !!nPend && <span className="ml-0.5 text-[10px] rounded-full bg-amber-100 text-amber-800 px-1.5">{nPend}</span>}
              </button>
            ))}
          </div>
          {!!totalPendiente.length && <p className="text-sm text-slate-600">Por reembolsar: <span className="font-semibold text-slate-900">{totalPendiente.map(([m, t]) => formatMoney(t, m)).join(' · ')}</span></p>}
        </div>

        <div className="relative z-10 space-y-4" inert={saving}>
          {loadError && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 flex flex-wrap items-center justify-between gap-2">
              {loadError}<Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => void load()}><RefreshCw className="w-3.5 h-3.5" />Reintentar</Button>
            </div>
          )}
          {loading && !pendientes && <p className="text-xs text-slate-500">Cargando…</p>}

          {tab === 'pendientes' && pendientes && (
            !pendientes.length
              ? <p className="text-sm text-emerald-700 flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" />No hay reembolsos pendientes.</p>
              : (
                <>
                  {pendientes.map(g => {
                    const todos = g.gastos.every(x => sel.has(x.id))
                    return (
                      <section key={`${g.abogado_id}-${g.moneda}`} className="border border-slate-200 rounded-xl bg-white overflow-hidden">
                        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 bg-slate-50 border-b border-slate-200">
                          <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                            <input type="checkbox" className="w-4 h-4 accent-[var(--theme-from)]" checked={todos} onChange={() => toggleGrupo(g)} aria-label={`Seleccionar todos los de ${g.abogado_nombre}`} />
                            {g.abogado_nombre}<span className="text-[11px] font-normal text-slate-500">{g.gastos.length} gasto(s)</span>
                          </label>
                          <span className="font-semibold tabular-nums">{formatMoney(g.total, g.moneda)}</span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[760px] text-xs">
                            <thead><tr className="text-left border-b border-slate-100">
                              <th className="w-8" /><th className={th}>Fecha</th><th className={th}>Proyecto · cliente</th><th className={th}>Concepto</th><th className={th}>Con el cliente</th><th className={cn(th, 'text-right')}>Monto</th><th className="w-8" />
                            </tr></thead>
                            <tbody className="divide-y divide-slate-100">
                              {g.gastos.map(x => (
                                <tr key={x.id} className={cn('align-top', sel.has(x.id) && 'bg-theme-light/50')}>
                                  <td className="py-2 pl-3"><input type="checkbox" className="w-4 h-4 accent-[var(--theme-from)]" checked={sel.has(x.id)} onChange={() => toggle(x.id)} aria-label={`Seleccionar gasto ${x.id}`} /></td>
                                  <td className="py-2 pr-3 whitespace-nowrap">{formatFecha(x.fecha)}<span className="block text-[10px] text-slate-500">hace {diasDesde(x.fecha)} días</span></td>
                                  <td className="py-2 pr-3">{x.proyecto_nombre}<span className="block text-[10px] text-slate-500">{x.cliente_nombre}</span></td>
                                  <td className="py-2 pr-3">{x.descripcion || <span className="text-slate-400">—</span>}{x.categoria_nombre && <span className="block text-[10px] text-slate-500">{x.categoria_nombre}</span>}</td>
                                  <td className="py-2 pr-3 whitespace-nowrap">{ESTADO_CLIENTE[x.status] ?? x.status}{x.prebill_id ? <span className="block text-[10px] text-slate-500">Prebill #{x.prebill_id}</span> : null}</td>
                                  <td className="py-2 pr-3 text-right tabular-nums font-semibold whitespace-nowrap">{formatMoney(x.monto, x.moneda)}</td>
                                  <td className="py-2 pr-2">{organizationId && <a href={gastoUrl(organizationId, x.id)} title="Ver el gasto" className="text-slate-400 hover:text-theme-text"><ExternalLink className="w-3.5 h-3.5" /></a>}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </section>
                    )
                  })}

                  <div className="sticky bottom-2 border border-theme-border rounded-xl bg-white/95 backdrop-blur p-3 shadow-sm flex flex-wrap items-end justify-between gap-3">
                    <p className="text-sm text-slate-700">
                      {sel.size ? <>Seleccionados: <span className="font-semibold">{resumen.map(r => `${r.n} · ${formatMoney(r.total, r.moneda)}`).join(' + ')}</span></> : 'Selecciona los gastos que ya se le pagaron al abogado.'}
                    </p>
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="space-y-1"><span className={labelCls}>Fecha del reembolso</span>
                        <Input type="date" max={hoyLocal()} className={cn(inputCls, 'w-40')} value={fecha} onChange={e => setFecha(e.target.value)} /></label>
                      <Button className={cn('h-9 border-0', gradientBtnCls)} disabled={!sel.size || !!fechaError || saving} onClick={() => void marcar()}>Marcar como reembolsado</Button>
                    </div>
                    {fechaError && <p role="alert" className="w-full text-xs text-red-700">{fechaError}</p>}
                  </div>
                </>
              )
          )}

          {tab === 'reembolsados' && hechos && (
            <section className="border border-slate-200 rounded-xl bg-white p-3 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h2 className="text-sm font-semibold text-slate-800">Reembolsados ({listaHechos.length})</h2>
                <select className={cn(inputCls, 'w-60 px-2 border')} value={abogado} onChange={e => setAbogado(e.target.value)} aria-label="Abogado">
                  <option value="">Todos los abogados</option>{abogadosHechos.map(a => <option key={a}>{a}</option>)}
                </select>
              </div>
              {!listaHechos.length ? <p className="text-sm text-slate-500">Todavía no hay reembolsos registrados.</p> : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-xs">
                    <thead><tr className="text-left border-b border-slate-200">
                      <th className={th}>Reembolsado</th><th className={th}>Abogado</th><th className={th}>Gasto</th><th className={th}>Proyecto · cliente</th><th className={cn(th, 'text-right')}>Monto</th><th className={th} />
                    </tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {listaHechos.map(x => (
                        <tr key={x.id} className="align-top">
                          <td className="py-2 pr-3 whitespace-nowrap">{formatFecha(x.reembolsado_en)}</td>
                          <td className="py-2 pr-3">{x.abogado_nombre}</td>
                          <td className="py-2 pr-3">#{x.id} · {formatFecha(x.fecha)}<span className="block text-[10px] text-slate-500">{x.descripcion}</span></td>
                          <td className="py-2 pr-3">{x.proyecto_nombre}<span className="block text-[10px] text-slate-500">{x.cliente_nombre}</span></td>
                          <td className="py-2 pr-3 text-right tabular-nums font-semibold whitespace-nowrap">{formatMoney(x.monto, x.moneda)}</td>
                          <td className="py-2 text-right"><Button variant="outline" size="sm" className="h-7 text-[11px] gap-1 border-slate-200" disabled={saving} onClick={() => void deshacer(x)}><Undo2 className="w-3 h-3" />Deshacer</Button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>
        <p className="mt-4 text-[11px] text-slate-500 relative z-10">El reembolso al abogado es independiente del cobro al cliente: no cambia la Prebill ni la factura. Desde aquí no se escribe en Books.</p>
      </Card>

      <StatusModal
        isOpen={statusModal.isOpen}
        onClose={statusModal.type === 'error' && !organizationId ? undefined : () => setStatusModal(prev => ({ ...prev, isOpen: false }))}
        type={statusModal.type} title={statusModal.title} message={statusModal.message}
      />
    </div>
  )
}

export default App
