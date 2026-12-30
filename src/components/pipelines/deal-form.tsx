"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { CURRENCIES } from "@/lib/currency";
import type {
  Contact,
  Conversation,
  Deal,
  DealStatus,
  PipelineStage,
  Profile,
} from "@/types";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getAgentEditableStageIds } from "@/lib/pipelines/agent-stages";
import {
  Check,
  X,
  Trash2,
  MessageSquare,
  DollarSign,
  Loader2,
  Search,
  MapPin,
  ExternalLink,
  AlertCircle
} from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { useProductos } from "@/hooks/use-productos"; 
import { ProductoCombobox } from "@/components/pipelines/producto-combobox";
import { useEntidadesBancarias } from "@/hooks/use-entidades-bancarias";
import { FORMA_PAGO_OPTIONS, TIPO_VENTA_OPTIONS, OPERADORA_OPTIONS } from "@/lib/deals/constants";
import type { FormaPago, TipoVenta, Operadora } from "@/types";
import { Checkbox } from "@/components/ui/checkbox";
import { getMissingContactFields } from "@/lib/contacts/completeness";
import { DealAttachments } from "@/components/pipelines/deal-attachments";
import { uploadStagedAttachments, type StagedAttachment } from "@/lib/deals/attachments-client";
import { recordAuditEvent } from "@/lib/audit/client";

interface DealFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deal?: Deal | null;
  pipelineId: string;
  stages: PipelineStage[];
  defaultStageId?: string;
  onSaved: () => void | Promise<void>;
}

export function DealForm({
  open,
  onOpenChange,
  deal,
  pipelineId,
  stages,
  defaultStageId,
  onSaved,
}: DealFormProps) {
  const t = useTranslations("Pipelines.form");
  const supabase = createClient();
  const { accountId, defaultCurrency, accountRole, profile } = useAuth(); 
  const isAgent = accountRole === "agent";
  // const lockStageForAgent = isAgent && !deal;
  // const lockStageForAgent = isAgent
  const isLocked = !!deal?.esta_integrado;

  // Un agente solo edita deals que están en las dos primeras etapas.
  const editableStageIds = useMemo(() => getAgentEditableStageIds(stages), [stages]);
  const stageReadOnlyForAgent =
    isAgent && !!deal && !editableStageIds.has(deal.stage_id);
  const isReadOnly = isLocked || stageReadOnlyForAgent; 
  const canUnlock = accountRole === "admin" || accountRole === "owner";
  const [unlocking, setUnlocking] = useState(false);

  // const [title, setTitle] = useState("");
  const [value, setValue] = useState("");
  const [currency, setCurrency] = useState(defaultCurrency);
  const [contactId, setContactId] = useState("");
  const [stageId, setStageId] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [expectedCloseDate, setExpectedCloseDate] = useState("");
  const [notes, setNotes] = useState("");
  const [productoId, setProductoId] = useState("");
  const { productos, loading: loadingProductos } = useProductos();
  const [icc, setIcc] = useState("");
  const [mesh, setMesh] = useState(false);
  const [direccionCompleta, setDireccionCompleta] = useState("");
  const [googleMapsLink, setGoogleMapsLink] = useState("");
  const [ordenDeVenta, setOrdenDeVenta] = useState("");
  const [fechaAlta, setFechaAlta] = useState("");
  const [celularAsignado, setCelularAsignado] = useState("");
  const [nip, setNip] = useState("");
  const [formaDePago, setFormaDePago] = useState<FormaPago | "">("");
  const [tipoDeVenta, setTipoDeVenta] = useState<TipoVenta | "">("");
  const [operadora, setOperadora] = useState<Operadora | "">("");
  const [entidadBancariaId, setEntidadBancariaId] = useState("");
  const [numeroCuenta, setNumeroCuenta] = useState("");
  const { entidades: entidadesBancarias, loading: loadingEntidades } = useEntidadesBancarias();

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [linkedConversation, setLinkedConversation] =
    useState<Conversation | null>(null);

  const [contactQuery, setContactQuery] = useState("");
  const [contactDropdownOpen, setContactDropdownOpen] = useState(false);
  const contactWrapperRef = useRef<HTMLDivElement>(null);
  const contactSearchSequenceRef = useRef(0);

  const [saving, setSaving] = useState(false);
  const [stagedAttachments, setStagedAttachments] = useState<StagedAttachment[]>([]);
  const [statusAction, setStatusAction] = useState<DealStatus | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  function contactLabel(c: Contact) {
    return c.nombre_completo?.trim() || c.name || c.phone || "";
  }

  async function handleUnlock() {
    if (!deal) return;
    setUnlocking(true);
    const { error } = await supabase
      .from("deals")
      .update({ esta_integrado: false, status: "open" })
      .eq("id", deal.id);
    setUnlocking(false);
    if (error) {
      toast.error(t("toastFailedUnlock"));
      return;
    }
    await recordAuditEvent({
      module: "Deal",
      recordId: deal.id,
      operation: "Desbloquear",
      payload: { esta_integrado: { before: true, after: false }, status: { before: deal.status, after: "open" } },
      salesOrder: deal.orden_de_venta,
    }).catch((err) => console.error("[audit] unlock:", err));
    toast.success(t("toastUnlocked"));
    await onSaved();
  }

  // Reset the form fields every time the sheet opens or its input
  // props change. This is a legitimate prop-driven sync; the rule is
  // over-cautious here, hence the block-level disable.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!open) return;
    setConfirmDelete(false);
    setStagedAttachments([]);
    if (deal) {
      // setTitle(deal.title);
      setValue(String(deal.value ?? ""));
      setCurrency(deal.currency || defaultCurrency);
      // contact_id is nullable when the contact has been deleted
      // (migration 004: ON DELETE SET NULL). "" means "no selection".
      setContactId(deal.contact_id ?? "");
      setStageId(deal.stage_id);
      setAssignedTo(deal.assigned_to ?? "");
      setExpectedCloseDate(deal.expected_close_date ?? "");
      setNotes(deal.notes ?? "");
      setProductoId(deal.producto_id ?? "");
      setIcc(deal.icc ?? "");
      setMesh(deal.mesh ?? false);
      setDireccionCompleta(deal.direccion_completa ?? "");
      setGoogleMapsLink(deal.google_maps_link ?? "");
      setOrdenDeVenta(deal.orden_de_venta ?? "");
      setFechaAlta(deal.fecha_alta ?? "");
      setCelularAsignado(deal.celular_asignado ?? "");
      setNip(deal.nip ?? "");      
      setFormaDePago(deal.forma_de_pago ?? "");
      setTipoDeVenta(deal.tipo_de_venta ?? "");
      setOperadora(deal.operadora ?? "");
      setEntidadBancariaId(deal.entidad_bancaria_id ?? "");
      setNumeroCuenta(deal.numero_cuenta ?? "");
    } else {
      // setTitle("");
      setValue("");
      setCurrency(defaultCurrency);
      setContactId("");
      setStageId(
        isAgent ? (stages[0]?.id ?? "") : (defaultStageId || stages[0]?.id || ""),
      );
      setAssignedTo(profile?.id ?? "");
      setExpectedCloseDate("");
      setNotes("");
      setProductoId("");
      setIcc("");
      setMesh(false);
      setDireccionCompleta("");
      setGoogleMapsLink("");
      setOrdenDeVenta("");
      setFechaAlta("");
      setCelularAsignado("");
      setNip("");
      setFormaDePago("");
      setTipoDeVenta("");
      setOperadora("");
      setEntidadBancariaId("");
      setNumeroCuenta("");
    }
    }, [open, deal, defaultStageId, stages, defaultCurrency, isAgent]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Load profiles and the currently selected contact once the sheet is open.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      const pageSize = 1000;
      const allProfiles: Profile[] = [];
      let profilesError: { message?: string } | null = null;

      try {
        for (let from = 0; ; from += pageSize) {
          const to = from + pageSize - 1;
          const { data, error } = await supabase
            .from("profiles")
            .select("*")
            .order("full_name")
            .order("id")
            .range(from, to);

          if (cancelled) return;
          if (error) {
            profilesError = error;
            break;
          }

          const rows = (data ?? []) as Profile[];
          allProfiles.push(...rows);
          if (rows.length < pageSize) break;
        }

        if (deal?.contact_id) {
          const { data, error } = await supabase
            .from("contacts")
            .select("*")
            .eq("id", deal.contact_id)
            .maybeSingle();
          if (cancelled) return;
          if (!error && data) {
            setContacts([data as Contact]);
          }
        }
      } finally {
        if (!cancelled) {
          setProfiles(allProfiles);
          if (profilesError) {
            console.error("Failed to load deal profiles:", profilesError);
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, supabase, deal?.contact_id]);

  // Cierra el dropdown al hacer click afuera
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        contactWrapperRef.current &&
        !contactWrapperRef.current.contains(e.target as Node)
      ) {
        setContactDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (!open || !contactDropdownOpen) return;

    const timeoutId = window.setTimeout(async () => {
      const sequence = ++contactSearchSequenceRef.current;
      const term = contactQuery.trim();
      setLoadingContacts(true);

      try {
        let query = supabase
          .from("contacts")
          .select("*")
          .order("name")
          .order("id")
          .range(0, 49);

        if (term) {
          const like = `%${term.replace(/[%_\\]/g, "\\$&")}%`;
          query = query.or(
            `name.ilike.${like},nombre_completo.ilike.${like},identificacion.ilike.${like},phone.ilike.${like},email.ilike.${like}`,
          );
        }

        const { data, error } = await query;
        if (sequence !== contactSearchSequenceRef.current) return;
        if (error) {
          setContacts([]);
          toast.error(t("toastFailedLoadContacts"));
          console.error("Failed to search deal contacts:", error);
          return;
        }

        setContacts((data ?? []) as Contact[]);
      } finally {
        if (sequence === contactSearchSequenceRef.current) {
          setLoadingContacts(false);
        }
      }
    }, 300);

    return () => {
      window.clearTimeout(timeoutId);
      contactSearchSequenceRef.current += 1;
      setLoadingContacts(false);
    };
  }, [open, contactDropdownOpen, contactQuery, supabase, t]);

  const filteredContacts = contacts;

  // Fetch linked conversation for the selected contact (newest open one).
  // Clearing on no-selection is sync with prop state; the populated
  // case runs setLinkedConversation inside the async fetch callback.
  useEffect(() => {
    if (!open || !contactId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLinkedConversation(null);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("conversations")
        .select("*")
        .eq("contact_id", contactId)
        .order("last_message_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (cancelled) return;
      setLinkedConversation((data as Conversation | null) ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, contactId, supabase]);

  useEffect(() => {
    if (!productoId) return;
    const producto = productos.find((p) => p.id === productoId);
    if (producto?.precioBase) {
      setValue(String(producto.precioBase.amount));
      setCurrency(producto.precioBase.currencyCode);
    }
  }, [productoId, productos]);

  async function handleSave() {
    // if (!title.trim() || !contactId || !stageId) {
    if (!productoId || !contactId || !stageId) {
      toast.error(t("toastRequired"));
      return;
    }

    if (!tipoDeVenta || !operadora) {
      toast.error(t("toastSaleFieldsRequired"));
      return;
    }

    // Red de seguridad: el buscador ya bloquea contactos incompletos.
    if (!deal) {
      const missing = getMissingContactFields(selectedContact);
      if (missing.length > 0) {
        toast.error(
          `${t("toastContactIncomplete")}: ${missing.map((k) => t(k)).join(", ")}`,
        );
        return;
      }
    }


    const isTransferencia = formaDePago === "Transferencia bancaria";
    if (isTransferencia && (!entidadBancariaId || !numeroCuenta.trim())) {
      toast.error(t("toastBankDetailsRequired"));
      return;
    }


    setSaving(true);

    const selectedProducto = productos.find((p) => p.id === productoId) ?? null;
    const resolvedTitle = selectedProducto?.name ?? (deal ? deal.title : "") ?? "";

    const payload = {
      // title: title.trim(),
      title: resolvedTitle,
      value: parseFloat(value) || 0,
      currency,
      contact_id: contactId,
      pipeline_id: pipelineId,
      stage_id: stageId,
      assigned_to: assignedTo || null,
      notes: notes.trim() || null,
      expected_close_date: expectedCloseDate || null,
      producto_id: productoId,
      producto_nombre: selectedProducto?.name ?? (deal ? deal.producto_nombre : null) ?? null,
      icc: icc.trim() || null,
      mesh,
      direccion_completa: direccionCompleta.trim() || null,
      google_maps_link: googleMapsLink.trim() || null,
      orden_de_venta: ordenDeVenta.trim() || null,
      fecha_alta: fechaAlta || null,
      celular_asignado: celularAsignado.trim() || null,
      nip: nip.trim() || null,      
      forma_de_pago: formaDePago || null,
      tipo_de_venta: tipoDeVenta || null,
      operadora: operadora || null,
      entidad_bancaria_id: isTransferencia ? entidadBancariaId || null : null,
      numero_cuenta: isTransferencia ? numeroCuenta.trim() || null : null,
    };

    let newDealId: string | null = null;

    if (deal) {
      const { error } = await supabase
        .from("deals")
        .update(payload)
        .eq("id", deal.id);
      if (error) {
        toast.error(error.code === "23505" ? t("toastOrdenDuplicada") : t("toastFailedSave"));
        setSaving(false);
        return;
      }
      await recordAuditEvent({
        module: "Deal",
        recordId: deal.id,
        operation: "Actualizar",
        payload,
        salesOrder: payload.orden_de_venta ? String(payload.orden_de_venta) : deal.orden_de_venta,
      }).catch((err) => console.error("[audit] deal update:", err));
    } else {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) {
        toast.error(t("toastNotSignedIn"));
        setSaving(false);
        return;
      }
      if (!accountId) {
        toast.error(t("toastNotLinked"));
        setSaving(false);
        return;
      }
      const { data: created, error } = await supabase
        .from("deals")
        .insert({ ...payload, user_id: user.id, account_id: accountId, status: "open" })
        .select("id")
        .single();
      if (error || !created) {
        toast.error(error?.code === "23505" ? t("toastOrdenDuplicada") : t("toastFailedCreate"));
        setSaving(false);
        return;
      }
      await recordAuditEvent({
        module: "Deal",
        recordId: created.id,
        operation: "Crear",
        payload,
        salesOrder: payload.orden_de_venta ? String(payload.orden_de_venta) : null,
      }).catch((err) => console.error("[audit] deal create:", err));
      newDealId = created.id as string;
    }

    // Sube los documentos pendientes ahora que el deal ya tiene id.
    const savedDealId = deal?.id ?? newDealId;
    let failedUploads = 0;
    if (savedDealId && stagedAttachments.length > 0) {
      failedUploads = (await uploadStagedAttachments(savedDealId, stagedAttachments)).length;
    }

    setSaving(false);
    toast.success(deal ? t("toastUpdated") : t("toastCreated"));
    if (failedUploads > 0) {
      toast.error(t("attachments.toastSomeFailed", { count: failedUploads }));
    }
    onOpenChange(false);
    onSaved();
  }

  async function handleStatusChange(status: DealStatus) {
    if (!deal) return;

    if (status === "won") {
      const missing: string[] = [];
      if (!productoId) missing.push(t("product"));
      if (!contactId) missing.push(t("contact"));
      if (!value || Number(value) <= 0) missing.push(t("value"));
      if (!currency) missing.push(t("currency"));
      if (!stageId) missing.push(t("stage"));
      if (!assignedTo) missing.push(t("assignedTo"));
      if (!direccionCompleta) missing.push(t("direccionCompleta"));
      //if (!googleMapsLink) missing.push(t("googleMapsLink"));
      if (!formaDePago) missing.push(t("formaDePago"));
      if (!ordenDeVenta) missing.push(t("ordenDeVenta"));
      if (!fechaAlta) missing.push(t("fechaAlta"));
      if (!tipoDeVenta) missing.push(t("tipoDeVenta"));
      if (!operadora) missing.push(t("operadora"));      

      if (missing.length > 0) {
        toast.error(`${t("toastMissingFields")}: ${missing.join(", ")}`);
        return;
      }

      setStatusAction("won");

      
      // Antes de sincronizar con Twenty, hay que guardar lo que esté
      // en el formulario ahora mismo — si no, la validación del cliente
      // puede pasar con datos que todavía no existen en la base.
      const isTransferencia = formaDePago === "Transferencia bancaria";
      const selectedProducto = productos.find((p) => p.id === productoId) ?? null;
      const { error: saveError } = await supabase
        .from("deals")
        .update({
          title: selectedProducto?.name ?? deal.title,
          value: parseFloat(value) || 0,
          currency,
          contact_id: contactId,
          pipeline_id: pipelineId,
          stage_id: stageId,
          assigned_to: assignedTo || null,
          notes: notes.trim() || null,
          expected_close_date: expectedCloseDate || null,
          producto_id: productoId,
          producto_nombre: selectedProducto?.name ?? deal.producto_nombre ?? null,
          icc: icc.trim() || null,
          mesh,
          direccion_completa: direccionCompleta.trim() || null,
          google_maps_link: googleMapsLink.trim() || null,
          orden_de_venta: ordenDeVenta.trim() || null,
          fecha_alta: fechaAlta || null,
          celular_asignado: celularAsignado.trim() || null,
          nip: nip.trim() || null,          
          forma_de_pago: formaDePago || null,
          tipo_de_venta: tipoDeVenta || null,
          operadora: operadora || null,
          entidad_bancaria_id: isTransferencia ? entidadBancariaId || null : null,
          numero_cuenta: isTransferencia ? numeroCuenta.trim() || null : null,
        })
        .eq("id", deal.id);

      if (saveError) {
        toast.error(saveError.code === "23505" ? t("toastOrdenDuplicada") : t("toastFailedSave"));
        setStatusAction(null);
        return;
      }

      try {
        const res = await fetch(`/api/deals/${deal.id}/mark-won`, { method: "POST" });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          toast.error(json?.error || t("toastFailedStatus"));
          return;
        }
        toast.success(t("toastMarkedWon"));
        onOpenChange(false);
        onSaved();
      } catch (err) {
        console.error(err);
        toast.error(t("toastFailedStatus"));
      } finally {
        setStatusAction(null);
      }
      return;
    }


    setStatusAction(status);
    const { error } = await supabase
      .from("deals")
      .update({ status })
      .eq("id", deal.id);
    setStatusAction(null);
    if (error) {
      toast.error(t("toastFailedStatus"));
      return;
    }
    toast.success(
      status === "lost" ? t("toastMarkedLost") : t("toastReopened"),
    );
    onOpenChange(false);
    onSaved();
  }

  async function handleDelete() {
    if (!deal) return;
    setDeleting(true);
    const response = await fetch(`/api/deals/${encodeURIComponent(deal.id)}`, {
      method: "DELETE",
    });
    setDeleting(false);
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      toast.error(
        typeof body?.error === "string"
          ? body.error
          : t("toastFailedDelete"),
      );
      return;
    }
    await recordAuditEvent({
      module: "Deal",
      recordId: deal.id,
      operation: "Eliminar",
      payload: null,
      salesOrder: deal.orden_de_venta,
    }).catch((err) => console.error("[audit] deal delete:", err));
    toast.success(t("toastDeleted"));
    setConfirmDelete(false);
    onOpenChange(false);
    onSaved();
  }

  const selectedContact = contacts.find((c) => c.id === contactId) ?? null;
  const contactInputValue = contactDropdownOpen
    ? contactQuery
    : selectedContact
      ? contactLabel(selectedContact)
      : "";
  const selectedProducto = productos.find((p) => p.id === productoId) ?? null;
  const selectedProductoPrecio = selectedProducto?.precioBase ?? null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="bg-popover border-border text-popover-foreground p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
      >
        <div className="flex h-full flex-col">
          <SheetHeader className="border-b border-border/50 p-4">
            <SheetTitle className="text-popover-foreground">
              {deal ? t("editDeal") : t("newDeal")}
            </SheetTitle>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* <div className="grid gap-2">
              <Label className="text-muted-foreground">{t("title")}</Label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("titlePlaceholder")}
                className="border-border bg-muted text-foreground"
              />
            </div> */}
            {isLocked && (
              // <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
              <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark-mode:border-amber-500/30 dark-mode:text-amber-300">
                <div className="flex items-center justify-between gap-2">
                  <span>{t("lockedBanner")}</span>
                  {canUnlock && (
                    <button
                      type="button"
                      onClick={handleUnlock}
                      disabled={unlocking}
                      // className="shrink-0 rounded bg-amber-500/20 px-2 py-1 font-medium text-amber-200 hover:bg-amber-500/30 disabled:opacity-50"
                      className="shrink-0 rounded bg-amber-500/25 px-2 py-1 font-medium text-amber-900 hover:bg-amber-500/40 disabled:opacity-50 dark-mode:bg-amber-500/20 dark-mode:text-amber-200 dark-mode:hover:bg-amber-500/30"
                    >
                      {unlocking ? t("unlocking") : t("unlockDeal")}
                    </button>
                  )}
                </div>
                {deal?.twenty_opportunity_id && (
                  <a
                    href={`https://ecufonemire.majoissolutions.com/object/opportunity/${deal.twenty_opportunity_id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1.5 inline-flex items-center gap-1 font-medium text-amber-800 underline-offset-2 hover:underline dark-mode:text-amber-200/80 dark-mode:hover:text-amber-100"
                  >
                    <ExternalLink className="h-3 w-3" />
                    {t("viewInTwenty")}
                  </a>
                )}
              </div>
            )}
            {stageReadOnlyForAgent && !isLocked && (
              <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                {t("stageReadOnlyBanner")}
              </div>
            )}
            <fieldset disabled={isReadOnly} className="min-w-0 space-y-3">
              <div className="grid gap-2">
                <Label className="text-muted-foreground">{t("product")}
                  <span className="text-red-400">*</span>
                </Label>
                <ProductoCombobox
                  productos={productos}
                  value={productoId}
                  onChange={setProductoId}
                  loading={loadingProductos}
                  placeholder={t("selectProduct")}
                  emptyText={t("noProductsFound")}
                  loadingText={t("loadingProducts")}
                />
              </div>

              <div className="grid gap-2 relative" ref={contactWrapperRef}>
                <Label className="text-muted-foreground">{t("contact")}
                  <span className="text-red-400">*</span>
                </Label>
                <div className="relative">
                  <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={contactInputValue}
                    onChange={(e) => {
                      setContactQuery(e.target.value);
                      setContactDropdownOpen(true);
                      if (contactId) setContactId("");
                    }}
                    onFocus={() => {
                      setContactQuery(contactInputValue);
                      setContactDropdownOpen(true);
                    }}
                    placeholder={t("selectContact")}
                    className="border-border bg-muted pl-7 pr-7 text-foreground"
                  />
                  {contactId && (
                    <button
                      type="button"
                      onClick={() => {
                        setContactId("");
                        setContactQuery("");
                        setContactDropdownOpen(true);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {contactDropdownOpen && (
                  <div className="absolute top-full left-0 z-50 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-border bg-popover shadow-lg">
                    {loadingContacts ? (
                      <p className="flex items-center gap-2 p-3 text-xs text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        {t("loadingContacts")}
                      </p>
                    ) : filteredContacts.length === 0 ? (
                      <p className="p-3 text-xs text-muted-foreground">
                        {t("noContactsFound")}
                      </p>
                    ) : (
                      filteredContacts.map((c) => {
                        const missing = getMissingContactFields(c);
                        const incomplete = missing.length > 0;
                        const missingText = missing.map((k) => t(k)).join(", ");
                        return (
                          <button
                            key={c.id}
                            type="button"
                            aria-disabled={incomplete}
                            onClick={() => {
                              if (incomplete) {
                                toast.error(
                                  t("contactIncompleteSelect", { fields: missingText }),
                                );
                                return;
                              }
                              setContactId(c.id);
                              setContactQuery(contactLabel(c));
                              setContactDropdownOpen(false);
                            }}
                            className={`flex w-full flex-col items-start px-3 py-2 text-left text-sm ${
                              incomplete ? "cursor-not-allowed" : "hover:bg-muted"
                            } ${c.id === contactId ? "bg-muted" : ""}`}
                          >
                            <span
                              className={
                                incomplete ? "text-muted-foreground" : "text-foreground"
                              }
                            >
                              {contactLabel(c)}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {[
                                c.name && c.name !== contactLabel(c) ? c.name : null,
                                c.identificacion,
                                c.phone,
                                c.email,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                            {incomplete && (
                              <span className="mt-0.5 flex items-center gap-1 text-xs text-amber-500">
                                <AlertCircle className="h-3 w-3 shrink-0" />
                                {t("contactMissingInline", { fields: missingText })}
                              </span>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                )}              

                {linkedConversation && (
                  <Link
                    href="/inbox"
                    className="mt-1 inline-flex items-center gap-1.5 self-start rounded-md bg-primary/10 px-2 py-1 text-xs text-primary hover:bg-primary/20"
                  >
                    <MessageSquare className="h-3 w-3" />
                    {t("linkToConversation")}
                  </Link>
                )}
              </div>

              <div className="grid grid-cols-[1fr_110px] gap-3">
                <div className="grid gap-2">
                  <Label className="text-muted-foreground">{t("value")}
                    <span className="text-red-400">*</span>
                  </Label>
                  <div className="relative">
                    <DollarSign className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      type="number"
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                      disabled={!!selectedProductoPrecio}
                      placeholder="0"
                      // className="border-border bg-muted pl-7 text-foreground"
                      className="border-border bg-muted pl-7 text-foreground disabled:opacity-60"
                    />
                  </div>
                </div>
                <div className="grid gap-2">
                  <Label className="text-muted-foreground">{t("currency")}
                    <span className="text-red-400">*</span>
                  </Label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    disabled={!!selectedProductoPrecio}
                    className="h-9 w-full rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code}
                      </option>
                    ))}
                  </select>
                </div>
                {selectedProductoPrecio && (
                  <p className="text-xs text-muted-foreground">
                    {t("valueFromProduct")}
                  </p>
                )}
              </div>

              <div className="grid gap-2">
                <Label className="text-muted-foreground">{t("expectedCloseDate")}</Label>
                <Input
                  type="date"
                  value={expectedCloseDate}
                  onChange={(e) => setExpectedCloseDate(e.target.value)}
                  className="border-border bg-muted text-foreground scheme-light"
                />
              </div>

              <div className="grid gap-2">
                <Label className="text-muted-foreground">{t("stage")}
                  <span className="text-red-400">*</span>
                </Label>
                <select
                  value={stageId}
                  onChange={(e) => setStageId(e.target.value)}
                  disabled={isAgent}
                  className="h-9 w-full rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {stages.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-2">
                <Label className="text-muted-foreground">{t("assignedTo")}
                  <span className="text-red-400">*</span>
                </Label>
                <select
                  value={assignedTo}
                  onChange={(e) => setAssignedTo(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary"
                >
                  <option value="">{t("unassigned")}</option>
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name || p.email}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-2">
                <Label className="text-muted-foreground">{t("notes")}</Label>
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t("notesPlaceholder")}
                  className="min-h-[100px] border-border bg-muted text-foreground"
                />
              </div>
              
              <div className="grid gap-2">
                <Label className="text-muted-foreground">{t("direccionCompleta")}
                  <span className="text-red-400">*</span>
                </Label>
                <Textarea
                  value={direccionCompleta}
                  onChange={(e) => setDireccionCompleta(e.target.value)}
                  placeholder={t("direccionCompletaPlaceholder")}
                  className="min-h-[70px] border-border bg-muted text-foreground"
                />
              </div>

              <div className="grid gap-2">
                <Label className="text-muted-foreground">{t("googleMapsLink")}</Label>
                <div className="relative">
                  <MapPin className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={googleMapsLink}
                    onChange={(e) => setGoogleMapsLink(e.target.value)}
                    placeholder={t("googleMapsLinkPlaceholder")}
                    className="border-border bg-muted pl-7 pr-8 text-foreground"
                  />
                  {googleMapsLink && (
                    <a
                      href={googleMapsLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              </div>

              <div className="grid gap-2">
                <Label className="text-muted-foreground">{t("icc")}</Label>
                <Input
                  value={icc}
                  onChange={(e) => setIcc(e.target.value)}
                  placeholder={t("iccPlaceholder")}
                  className="border-border bg-muted text-foreground"
                />
              </div>
              <div className="grid gap-2">
                <Label className="text-muted-foreground">{t("ordenDeVenta")}</Label>
                <Input
                  value={ordenDeVenta}
                  onChange={(e) => setOrdenDeVenta(e.target.value)}
                  placeholder={t("ordenDeVentaPlaceholder")}
                  className="border-border bg-muted text-foreground"
                />
              </div>
            <div className="grid gap-2">
              <Label className="text-muted-foreground">{t("fechaAlta")}</Label>
              <Input
                type="date"
                value={fechaAlta}
                onChange={(e) => setFechaAlta(e.target.value)}
                className="border-border bg-muted text-foreground scheme-light"
              />
            </div>

            <div className="grid gap-2">
              <Label className="text-muted-foreground">{t("celularAsignado")}</Label>
              <Input
                value={celularAsignado}
                onChange={(e) => setCelularAsignado(e.target.value)}
                placeholder={t("celularAsignadoPlaceholder")}
                className="border-border bg-muted text-foreground"
              />
            </div>

            <div className="grid gap-2">
              <Label className="text-muted-foreground">{t("nip")}</Label>
              <Input
                value={nip}
                onChange={(e) => setNip(e.target.value)}
                placeholder={t("nipPlaceholder")}
                className="border-border bg-muted text-foreground"
              />
            </div>              

              <div className="flex items-center gap-2.5">
                <Checkbox
                  id="deal-mesh"
                  checked={mesh}
                  onCheckedChange={(checked) => setMesh(checked === true)}
                />
                <Label htmlFor="deal-mesh" className="text-muted-foreground cursor-pointer">
                  {t("mesh")}
                </Label>
              </div>

              <div className="grid gap-2">
                <Label className="text-muted-foreground">{t("formaDePago")}
                  <span className="text-red-400">*</span>
                </Label>
                <select
                  value={formaDePago}
                  onChange={(e) => {
                    const next = e.target.value as FormaPago | "";
                    setFormaDePago(next);
                    // Al salir de Transferencia Bancaria, limpiamos los
                    // campos bancarios para que no queden datos ocultos
                    // desincronizados si el usuario ya los había llenado.
                    if (next !== "Transferencia bancaria") {
                      setEntidadBancariaId("");
                      setNumeroCuenta("");
                    }
                  }}
                  className="h-9 w-full rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary"
                >
                  <option value="" disabled>
                    {t("selectFormaDePago")}
                  </option>
                  {FORMA_PAGO_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </div>

              {/* {!isAgent && (
                <> */}
                  <div className="grid gap-2">
                    <Label className="text-muted-foreground">
                      {t("tipoDeVenta")} <span className="text-red-400">*</span>
                    </Label>
                    <select
                      value={tipoDeVenta}
                      onChange={(e) => setTipoDeVenta(e.target.value as TipoVenta | "")}
                      className="h-9 w-full rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary"
                    >
                      <option value="" disabled>
                        {t("selectTipoDeVenta")}
                      </option>
                      {TIPO_VENTA_OPTIONS.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid gap-2">
                    <Label className="text-muted-foreground">
                      {t("operadora")} <span className="text-red-400">*</span>
                    </Label>
                    <select
                      value={operadora}
                      onChange={(e) => setOperadora(e.target.value as Operadora | "")}
                      className="h-9 w-full rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary"
                    >
                      <option value="" disabled>
                        {t("selectOperadora")}
                      </option>
                      {OPERADORA_OPTIONS.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  </div>
                {/* </>
              )}             */}

              {formaDePago === "Transferencia bancaria" && (
                <>
                  <div className="grid gap-2">
                    <Label className="text-muted-foreground">
                      {t("entidadBancaria")} <span className="text-red-400">*</span>
                    </Label>
                    <select
                      value={entidadBancariaId}
                      onChange={(e) => setEntidadBancariaId(e.target.value)}
                      disabled={loadingEntidades}
                      className="h-9 w-full rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary disabled:opacity-60"
                    >
                      <option value="" disabled>
                        {t("selectEntidadBancaria")}
                      </option>
                      {entidadesBancarias.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.nombre}
                        </option>
                      ))}
                    </select>
                    {loadingEntidades && (
                      <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        {t("loadingEntidades")}
                      </p>
                    )}
                  </div>

                  <div className="grid gap-2">
                    <Label className="text-muted-foreground">
                      {t("numeroCuenta")} <span className="text-red-400">*</span>
                    </Label>
                    <Input
                      value={numeroCuenta}
                      onChange={(e) => setNumeroCuenta(e.target.value)}
                      placeholder={t("numeroCuentaPlaceholder")}
                      className="border-border bg-muted text-foreground"
                    />
                  </div>
                </>
              )}
              {deal && (
                <div className="space-y-2 rounded-lg border border-border bg-muted/50 p-3">
                  <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    {t("status")}
                  </p>
                  {/* <div className="flex gap-2"> */}
                  {!isAgent && (
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        onClick={() => handleStatusChange("won")}
                        disabled={!!statusAction || deal.status === "won"}
                        className="flex-1 bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                      >
                        {statusAction === "won" ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <>
                            <Check className="mr-1 h-4 w-4" />
                            {t("markAsWon")}
                          </>
                        )}
                      </Button>
                      <Button
                        type="button"
                        onClick={() => handleStatusChange("lost")}
                        disabled={!!statusAction || deal.status === "lost"}
                        className="flex-1 bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        {statusAction === "lost" ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <>
                            <X className="mr-1 h-4 w-4" />
                            {t("markAsLost")}
                          </>
                        )}
                      </Button>
                    </div>
                  )}
                  {deal.status && deal.status !== "open" && (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => handleStatusChange("open")}
                      disabled={!!statusAction}
                      className="w-full text-muted-foreground hover:text-foreground"
                    >
                      {t("reopenDeal")}
                    </Button>
                  )}
                </div>
              )}
            </fieldset>
            <DealAttachments
              dealId={deal?.id ?? null}
              readOnly={isReadOnly}
              staged={stagedAttachments}
              onStagedChange={setStagedAttachments}
            />
          </div>

            <div className="border-t border-border/50 bg-popover/80 p-4">
              {!(isAgent && isReadOnly) && (
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    onClick={() => onOpenChange(false)}
                    className="flex-1 border-border bg-transparent text-muted-foreground hover:bg-muted"
                  >
                    {t("cancel")}
                  </Button>
                  <Button
                    onClick={handleSave}
                    // disabled={saving || !title.trim() || !contactId || !stageId}
                    // disabled={saving || !productoId || !contactId || !stageId}
                    disabled={
                      saving ||
                      !productoId ||
                      !contactId ||
                      !stageId ||
                      !tipoDeVenta ||
                      !operadora ||
                      (formaDePago === "Transferencia bancaria" &&
                        (!entidadBancariaId || !numeroCuenta.trim()))
                    }
                    className="flex-1 bg-primary text-primary-foreground hover:bg-primary/90"
                  >
                    {saving ? t("saving") : deal ? t("saveChanges") : t("createDeal")}
                  </Button>
                </div>
              )}

              {deal &&
              !(isAgent && isReadOnly) &&
                (confirmDelete ? (
                  <div className="mt-3 flex items-center justify-between gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs">
                    <span className="text-red-300">{t("deletePrompt")}</span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        disabled={deleting}
                        className="rounded px-2 py-1 text-muted-foreground hover:bg-muted"
                      >
                        {t("cancel")}
                      </button>
                      <button
                        type="button"
                        onClick={handleDelete}
                        disabled={deleting}
                        className="rounded bg-red-600 px-2 py-1 font-medium text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        {deleting ? t("deleting") : t("confirm")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="mt-3 flex w-full items-center justify-center gap-1 text-xs text-red-400 hover:text-red-300"
                  >
                    <Trash2 className="h-3 w-3" />
                    {t("deleteDeal")}
                  </button>
                ))}
            </div>
          
        </div>
      </SheetContent>
    </Sheet>
  );
}
