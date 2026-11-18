import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

const toModule = source => 'data:text/javascript;base64,' + Buffer.from(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } }).outputText).toString('base64')
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8')
const api = read('../src/lib/api.ts').replace(/import\.meta\.env\.DEV/g, 'true').replace(/import\.meta\.env\.\w+/g, 'undefined')
const lib = await import(toModule(read('../src/lib/reembolsos.ts').replace("from './api'", `from '${toModule(api)}'`)))

const grupos = [
  { abogado_id: 20, abogado_nombre: 'Ana', moneda: 'MXN', total: 280, gastos: [{ id: 27, monto: 280, moneda: 'MXN' }] },
  { abogado_id: 21, abogado_nombre: 'Luis', moneda: 'MXN', total: 640.1, gastos: [{ id: 26, monto: 640.1, moneda: 'MXN' }] },
  { abogado_id: 21, abogado_nombre: 'Luis', moneda: 'USD', total: 50, gastos: [{ id: 30, monto: 50, moneda: 'USD' }] },
]

test('fecha del reembolso: obligatoria y no futura', () => {
  assert.equal(lib.validateFecha('', '2026-11-18'), 'Elige la fecha del reembolso.')
  assert.equal(lib.validateFecha('2026-11-19', '2026-11-18'), 'La fecha del reembolso no puede ser futura.')
  assert.equal(lib.validateFecha('2026-11-18', '2026-11-18'), null)
  assert.equal(lib.hoyLocal(new Date(2026, 0, 5)), '2026-01-05')
})

test('total de la selección por moneda, sin mezclar', () => {
  assert.deepEqual(lib.totalSeleccion(grupos, new Set([27, 26, 30])), [{ moneda: 'MXN', total: 920.1, n: 2 }, { moneda: 'USD', total: 50, n: 1 }])
  assert.deepEqual(lib.totalSeleccion(grupos, new Set()), [])
})

test('marcar varios: sigue tras un rechazo claro, se detiene ante un resultado incierto', async () => {
  const llamadas = []
  const r = await lib.marcarVarios([1, 2, 3, 4], async id => {
    llamadas.push(id)
    if (id === 2) throw Object.assign(new Error('ya estaba reembolsado'), { uncertain: false })
    if (id === 3) throw Object.assign(new Error('Se perdió la respuesta.'), { uncertain: true })
  })
  assert.deepEqual(llamadas, [1, 2, 3])
  assert.deepEqual(r, { ok: [1], rechazados: [{ id: 2, error: 'ya estaba reembolsado' }], incierto: { id: 3, error: 'Se perdió la respuesta.' }, sinIntentar: [4] })
})

test('escrituras: ruta y cuerpo; red caída = incierto; 409 con el mensaje de la API', async () => {
  const original = globalThis.fetch
  try {
    let req
    globalThis.fetch = async (u, o) => { req = [u, o.method, o.body]; return new Response(JSON.stringify({ id: 26 }), { status: 200 }) }
    await lib.marcarReembolso('636939444', 26, '2026-11-18')
    assert.deepEqual(req, ['/api/636939444/gastos/26/reembolso', 'POST', '{"fecha":"2026-11-18"}'])
    await lib.deshacerReembolso('636939444', 26)
    assert.deepEqual(req, ['/api/636939444/gastos/26/reembolso', 'DELETE', undefined])
    globalThis.fetch = async () => { throw new TypeError('x') }
    await assert.rejects(lib.marcarReembolso('1', 26, ''), e => e.uncertain === true)
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'El gasto #26 ya estaba reembolsado.', stage: 'reembolso', outcome_unknown: false }), { status: 409 })
    await assert.rejects(lib.marcarReembolso('1', 26, ''), e => e.uncertain === false && /ya estaba/.test(e.message))
  } finally { globalThis.fetch = original }
})
