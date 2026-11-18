# Reembolsos a abogados

Slate del proyecto Gastos (`ExpensesForAptusFinancials`). Gastos que un abogado pagó de su bolsa
(`pagado_por = abogado`) y el registro de cuándo el despacho se los devolvió. No escribe en Books.

- **Pendientes**: agrupados por abogado y moneda, con su estado con el cliente. Se seleccionan,
  se elige la fecha del reembolso (hoy por omisión, nunca futura) y se marcan, con confirmación.
  Se marcan uno por uno; si el resultado de uno es incierto (se perdió la respuesta) se detiene.
- **Reembolsados**: historial por abogado, con "Deshacer" (vuelve a pendiente).

El reembolso al abogado es independiente del cobro al cliente (no cambia la Prebill ni la factura).
Abre con `?organization_id=<org de Books>`; opcional `?origin=` para el botón Regresar.
Variables (opcionales): `VITE_API_BASE_URL`, `VITE_CALENDAR_URL`, `VITE_ENTRY_URL`.

```bash
npm install
npm test
npm run build   # salida en dist/
```
