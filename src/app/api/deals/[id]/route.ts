import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { deleteTwentyOpportunity } from "@/lib/crm/twenty";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase } = await requireRole("agent");
    const { id: dealId } = await params;

    const { data: deal, error: loadError } = await supabase
      .from("deals")
      .select("id, twenty_opportunity_id")
      .eq("id", dealId)
      .maybeSingle();

    if (loadError) {
      console.error("[deals/[id] DELETE] load error:", loadError);
      return NextResponse.json({ error: "Failed to load deal" }, { status: 500 });
    }
    if (!deal) {
      return NextResponse.json({ error: "Deal not found" }, { status: 404 });
    }

    if (deal.twenty_opportunity_id) {
      await deleteTwentyOpportunity(deal.twenty_opportunity_id);
    }

    const { error: deleteError } = await supabase
      .from("deals")
      .delete()
      .eq("id", dealId);

    if (deleteError) {
      console.error("[deals/[id] DELETE] delete error:", deleteError);
      return NextResponse.json(
        { error: "The Majois CRM deletion succeeded but the deal could not be removed locally" },
        { status: 500 },
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith("Majois CRM:")
    ) {
      console.error("[deals/[id] DELETE] Twenty deletion failed:", error);
      return NextResponse.json({ error: error.message }, { status: 502 });
    }
    return toErrorResponse(error);
  }
}
