import { API_BASE } from './api'

// Reembolsos a abogados (gastos que un abogado pagó de su bolsa) vía expense_services.
// Marcar el reembolso no toca el cobro al cliente ni escribe en Books.
export interface Gasto {
  id: number; proyecto_id: number; fecha: string; monto: number; moneda: string; descripcion?: string | null
  categoria_nombre?: string | null; tipo?: string; facturable?: number; pagado_por: string
  abogado_id: number | null; abogado_nombre?: string | null; reembolso_estado: 'pendiente' | 'reembolsado' | null; reembolsado_en?: string | null
  proyecto_nombre?: string | null; cliente_nombre?: string | null; status: string; prebill_id?: number | null
}
export interface GrupoPendiente { abogado_id: number; abogado_nombre: string; moneda: string; total: number; gastos: Gasto[] }

type Uncertain = Error & { uncertain?: boolean }
const fail = (message: string, uncertain: boolean) => Object.assign(new Error(message), { uncertain }) as Uncertain
const url = (org: string, path: string) => `${API_BASE}/${encodeURIComponent(org)}/${path}`

async function read<T>(org: string, path: string, valid: (d: unknown) => boolean): Promise<T> {
  let response: Response
  try { response = await fetch(url(org, path)) } catch { throw new Error('No hay conexión con el servicio de Aptus.') }
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.error || 'No se pudo cargar.')
  if (!valid(data)) throw new Error('Respuesta inesperada del servicio de Aptus.')
  return data as T
}

// Red caída o respuesta sin la forma esperada = resultado incierto.
async function write<T>(org: string, method: 'POST' | 'DELETE', path: string, body: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(url(org, path), { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60000) })
  } catch {
    throw fail('Se perdió la respuesta. Recarga para comprobar si el cambio se guardó.', true)
  }
  const data = await response.json().catch(() => null)
  if (!response.ok && !data && response.status >= 400 && response.status < 500) {
    throw fail(response.status === 404 ? 'La función de Catalyst no tiene esta ruta (HTTP 404). Despliega la versión actual de expense_services.' : `El servidor rechazó la petición (HTTP ${response.status}).`, false)
  }
  if (!response.ok) {
    const uncertain = data?.outcome_unknown === true || !data?.stage
    throw fail(`${data?.error || 'No se pudo confirmar el cambio.'}${uncertain ? ' Recarga para comprobar si se guardó.' : ''}`, uncertain)
  }
  if (!data || typeof data !== 'object') throw fail('No se pudo confirmar el cambio. Recarga para comprobar si se guardó.', true)
  return data as T
}

export const getPendientes = (org: string) => read<GrupoPendiente[]>(org, 'reembolsos', Array.isArray)
export const getReembolsados = (org: string) => read<Gasto[]>(org, 'gastos?pagado_por=abogado&reembolso_estado=reembolsado', Array.isArray)
export const marcarReembolso = (org: string, id: number, fecha: string) => write<Gasto>(org, 'POST', `gastos/${id}/reembolso`, fecha ? { fecha } : {})
export const deshacerReembolso = (org: string, id: number) => write<Gasto>(org, 'DELETE', `gastos/${id}/reembolso`, null)

// ── Lógica pura ──
export const hoyLocal = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function validateFecha(fecha: string, hoy = hoyLocal()): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return 'Elige la fecha del reembolso.'
  if (fecha > hoy) return 'La fecha del reembolso no puede ser futura.'
  return null
}

// Total de lo seleccionado, por moneda (no se suman monedas distintas).
export function totalSeleccion(grupos: GrupoPendiente[], sel: Set<number>): { moneda: string; total: number; n: number }[] {
  const m = new Map<string, { moneda: string; total: number; n: number }>()
  for (const g of grupos) for (const x of g.gastos) {
    if (!sel.has(x.id)) continue
    const t = m.get(x.moneda) ?? { moneda: x.moneda, total: 0, n: 0 }
    t.total = Math.round((t.total + Number(x.monto)) * 100) / 100; t.n += 1
    m.set(x.moneda, t)
  }
  return [...m.values()]
}

// Marca uno por uno (la API no tiene alta en lote). Se detiene si el resultado de uno es incierto,
// para no seguir a ciegas; los rechazos claros (409, 400) se reportan y se continúa con los demás.
export interface ResultadoLote { ok: number[]; rechazados: { id: number; error: string }[]; incierto: { id: number; error: string } | null; sinIntentar: number[] }
export async function marcarVarios(ids: number[], marcar: (id: number) => Promise<unknown>): Promise<ResultadoLote> {
  const r: ResultadoLote = { ok: [], rechazados: [], incierto: null, sinIntentar: [] }
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]
    try { await marcar(id); r.ok.push(id) }
    catch (e) {
      const error = e instanceof Error ? e.message : 'Error.'
      if ((e as Uncertain)?.uncertain) { r.incierto = { id, error }; r.sinIntentar = ids.slice(i + 1); break }
      r.rechazados.push({ id, error })
    }
  }
  return r
}

export const ESTADO_CLIENTE: Record<string, string> = {
  capturado: 'Capturado', liberado: 'Liberado', en_prebill: 'En Prebill', facturado: 'Facturado al cliente', no_facturable: 'No se cobra al cliente',
}
export function formatMoney(n: number, moneda?: string) {
  const s = (Number(n) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return moneda ? `${s} ${moneda}` : s
}
export function formatFecha(iso?: string | null) {
  const [y, m, d] = (iso || '').slice(0, 10).split('-')
  return y && m && d ? `${d}/${m}/${y}` : (iso || '—')
}
export const diasDesde = (iso: string, hoy = hoyLocal()) => Math.max(0, Math.round((Date.parse(hoy) - Date.parse(iso.slice(0, 10))) / 86400000))
