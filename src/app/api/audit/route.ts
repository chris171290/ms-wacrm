import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";

export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole("owner");
    const url = new URL(request.url);
    let query = supabase
      .from("audit_activity_logs")
      .select("*")
      .eq("account_id", accountId)
      .order("created_at", { ascending: false })
      .limit(500);

    const user = url.searchParams.get("user");
    const ip = url.searchParams.get("ip");
    const moduleName = url.searchParams.get("module");
    const operation = url.searchParams.get("operation");
    const recordId = url.searchParams.get("record_id");
    const salesOrder = url.searchParams.get("sales_order");
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");

    if (user) query = query.ilike("user_name", `%${user}%`);
    if (ip) query = query.ilike("ip_address", `%${ip}%`);
    if (moduleName) query = query.eq("module", moduleName);
    if (operation) query = query.eq("operation", operation);
    if (recordId) query = query.eq("record_id", recordId);
    if (salesOrder) query = query.ilike("sales_order", `%${salesOrder}%`);
    if (from) query = query.gte("created_at", from);
    if (to) query = query.lte("created_at", to);

    const { data, error } = await query;
    if (error) {
      console.error("[api/audit] query error:", error);
      return NextResponse.json({ error: "No se pudo cargar la auditoría" }, { status: 500 });
    }
    return NextResponse.json({ items: data ?? [] });
  } catch (err) {
    return toErrorResponse(err);
  }
}
