// Función del proyecto Gastos (ExpensesForAptusFinancials): expense_services.
// Desarrollo usa el proxy de Vite (mismo origen); VITE_API_BASE_URL la reemplaza si se define.
const FALLBACK_API = 'https://expensesforaptusfinancials-730085095.development.catalystserverless.com/server/expense_services'
export const API_BASE = import.meta.env.DEV
  ? '/api'
  : (import.meta.env.VITE_API_BASE_URL || FALLBACK_API).replace(/\/$/, '')

// A dónde regresa "Regresar" si no llega ?origin= (calendario de gastos).
export const CALENDAR_URL = import.meta.env.VITE_CALENDAR_URL || 'https://universal-expenseentry-calendar.onslate.com/'

// Captura de gastos, para abrir un gasto (?gasto_id=).
export const ENTRY_URL = import.meta.env.VITE_ENTRY_URL || 'https://universal-aptus-expenseentry.onslate.com/'
export function gastoUrl(org: string, gastoId: number) {
  const u = new URL(ENTRY_URL)
  u.searchParams.set('organization_id', org); u.searchParams.set('gasto_id', String(gastoId)); u.searchParams.set('origin', window.location.href)
  return u.toString()
}
