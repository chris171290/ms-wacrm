"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type AuditLog = {
  id: string;
  user_name: string | null;
  user_id: string | null;
  ip_address: string | null;
  module: "Contacto" | "Deal";
  record_id: string;
  sales_order: string | null;
  operation: "Crear" | "Actualizar" | "Eliminar" | "Integrar" | "Desbloquear";
  payload: unknown;
  created_at: string;
};

export default function AuditPage() {
  const { accountRole } = useAuth();
  const [items, setItems] = useState<AuditLog[]>([]);
  const [selected, setSelected] = useState<AuditLog | null>(null);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({
    user: "", ip: "", module: "", operation: "", record_id: "", sales_order: "", from: "", to: "",
  });

  async function load(extra = filters) {
    setLoading(true);
    const params = new URLSearchParams();
    Object.entries(extra).forEach(([key, value]) => {
      if (value) params.set(key, value);
    });
    const response = await fetch(`/api/audit?${params.toString()}`, { cache: "no-store" });
    const json = await response.json();
    setItems(response.ok ? json.items ?? [] : []);
    setLoading(false);
  }

  useEffect(() => {
    if (accountRole !== "owner") return;
    void (async () => {
      setLoading(true);
      const response = await fetch("/api/audit", { cache: "no-store" });
      const json = await response.json();
      setItems(response.ok ? json.items ?? [] : []);
      setLoading(false);
    })();
  }, [accountRole]);

  if (accountRole !== "owner") {
    return <div className="rounded-lg border p-6 text-sm text-muted-foreground">No tienes permiso para ver la auditoría.</div>;
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Auditoría</h1>
        <p className="text-sm text-muted-foreground">Historial de actividad de contactos y deals</p>
      </div>

      <div className="grid gap-2 rounded-lg border p-3 md:grid-cols-4">
        {([
          ["user", "Usuario"], ["ip", "IP"], ["record_id", "ID registro"], ["sales_order", "Orden de venta"],
          ["from", "Desde"], ["to", "Hasta"],
        ] as const).map(([key, label]) => (
          <Input key={key} type={key === "from" || key === "to" ? "datetime-local" : "text"}
            placeholder={label} value={filters[key]} onChange={(e) => setFilters((v) => ({ ...v, [key]: e.target.value }))} />
        ))}
        <select className="h-9 rounded-md border bg-background px-3 text-sm" value={filters.module}
          onChange={(e) => setFilters((v) => ({ ...v, module: e.target.value }))}>
          <option value="">Módulo</option><option>Contacto</option><option>Deal</option>
        </select>
        <select className="h-9 rounded-md border bg-background px-3 text-sm" value={filters.operation}
          onChange={(e) => setFilters((v) => ({ ...v, operation: e.target.value }))}>
          <option value="">Operación</option>{["Crear", "Actualizar", "Eliminar", "Integrar", "Desbloquear"].map((v) => <option key={v}>{v}</option>)}
        </select>
        <Button onClick={() => load()} disabled={loading}>Filtrar</Button>
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Fecha</TableHead><TableHead>Usuario</TableHead><TableHead>IP</TableHead>
            <TableHead>Módulo</TableHead><TableHead>Operación</TableHead><TableHead>ID</TableHead><TableHead>Orden de venta</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {items.map((item) => (
              <TableRow key={item.id} className="cursor-pointer" onClick={() => setSelected(item)}>
                <TableCell>{new Date(item.created_at).toLocaleString()}</TableCell>
                <TableCell>{item.user_name ?? item.user_id ?? "-"}</TableCell>
                <TableCell>{item.ip_address ?? "-"}</TableCell>
                <TableCell>{item.module}</TableCell>
                <TableCell>{item.operation}</TableCell>
                <TableCell className="max-w-32 truncate">{item.record_id}</TableCell>
                <TableCell>{item.sales_order ?? "-"}</TableCell>
              </TableRow>
            ))}
            {!loading && items.length === 0 && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">Sin resultados</TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>

      <Sheet open={!!selected} onOpenChange={(open) => !open && setSelected(null)}>
        <SheetContent side="right" className="w-[420px] overflow-y-auto sm:max-w-[420px]">
          {selected && <>
            <SheetHeader><SheetTitle>Detalle de {selected.operation}</SheetTitle></SheetHeader>
            <dl className="mt-5 grid grid-cols-[130px_1fr] gap-y-3 text-sm">
              <dt className="text-muted-foreground">Usuario</dt><dd>{selected.user_name ?? selected.user_id}</dd>
              <dt className="text-muted-foreground">Fecha</dt><dd>{new Date(selected.created_at).toLocaleString()}</dd>
              <dt className="text-muted-foreground">IP</dt><dd>{selected.ip_address ?? "-"}</dd>
              <dt className="text-muted-foreground">Módulo</dt><dd>{selected.module}</dd>
              <dt className="text-muted-foreground">ID registro</dt><dd className="break-all">{selected.record_id}</dd>
              <dt className="text-muted-foreground">Orden de venta</dt><dd>{selected.sales_order ?? "-"}</dd>
              <dt className="text-muted-foreground">Operación</dt><dd>{selected.operation}</dd>
            </dl>
            <div className="mt-6">
              <h3 className="mb-2 text-sm font-medium">Payload</h3>
              {selected.payload === null ? <p className="text-sm text-muted-foreground">null</p> :
                <pre className="overflow-auto rounded-md bg-muted p-3 text-xs">{JSON.stringify(selected.payload, null, 2)}</pre>}
            </div>
          </>}
        </SheetContent>
      </Sheet>
    </div>
  );
}
