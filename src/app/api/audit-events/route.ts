import { NextResponse } from "next/server";
import { getCurrentAccount, toErrorResponse } from "@/lib/auth/account";

function getClientIp(request: Request): string | null {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) return forwardedFor.split(",")[0].trim();
  const realIp = request.headers.get("x-real-ip");
  return realIp?.trim() || null;
}

export async function POST(request: Request) {
  try {
    const ctx = await getCurrentAccount();
    const body = await request.json().catch(() => null) as {
      module?: unknown;
      recordId?: unknown;
      operation?: unknown;
      payload?: unknown;
      salesOrder?: unknown;
    } | null;

    if (!body ||
      (body.module !== "Contacto" && body.module !== "Deal") ||
      typeof body.recordId !== "string" ||
      typeof body.operation !== "string") {
      return NextResponse.json({ error: "Datos de auditoría inválidos" }, { status: 400 });
    }

    const validOperations = ["Crear", "Actualizar", "Eliminar", "Integrar", "Desbloquear"];
    if (!validOperations.includes(body.operation)) {
      return NextResponse.json({ error: "Operación de auditoría inválida" }, { status: 400 });
    }

    let salesOrder: string | null =
      body.module === "Deal" && typeof body.salesOrder === "string"
        ? body.salesOrder
        : null;

    if (body.module === "Deal" && !salesOrder) {
      const { data: deal } = await ctx.supabase
        .from("deals")
        .select("orden_de_venta")
        .eq("id", body.recordId)
        .eq("account_id", ctx.accountId)
        .maybeSingle();
      salesOrder = deal?.orden_de_venta ?? null;
    }

    const { data: actor } = await ctx.supabase
      .from("profiles")
      .select("full_name, email")
      .eq("user_id", ctx.userId)
      .maybeSingle();

    const { error } = await ctx.supabase.from("audit_activity_logs").insert({
      account_id: ctx.accountId,
      user_id: ctx.userId,
      user_name: actor?.full_name ?? actor?.email ?? null,
      ip_address: getClientIp(request),
      module: body.module,
      record_id: body.recordId,
      sales_order: body.module === "Deal" ? salesOrder : null,
      operation: body.operation,
      payload: body.operation === "Eliminar" ? null : body.payload,
    });

    if (error) {
      console.error("[api/audit-events] insert error:", error);
      return NextResponse.json({ error: "No se pudo registrar la actividad" }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
