export type AuditModule = "Contacto" | "Deal";
export type AuditOperation =
  | "Crear"
  | "Actualizar"
  | "Eliminar"
  | "Integrar"
  | "Desbloquear";

export async function recordAuditEvent(input: {
  module: AuditModule;
  recordId: string;
  operation: AuditOperation;
  payload: unknown;
  salesOrder?: string | null;
}) {
  const response = await fetch("/api/audit-events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error ?? "No se pudo registrar la actividad");
  }
}
