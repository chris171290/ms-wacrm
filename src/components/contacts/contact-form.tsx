'use client';

import { useState, useEffect, useRef } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { addContactTag, deleteContactTag } from '@/lib/contacts/tag-api';
import { recordAuditEvent } from '@/lib/audit/client';
import { toast } from 'sonner';
import type { Contact, Tag, ContactTag, ContactStatus } from '@/types';
import {
  findExistingContact,
  isExactMatch,
  isUniqueViolation,
  type ExistingContact,
} from '@/lib/contacts/dedupe';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Loader2, AlertTriangle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  CONTACT_STATUS_OPTIONS,
  SHOW_LEGACY_CONTACT_FIELDS,
} from '@/lib/contacts/constants';
import { validarIdentificacionEcuador } from '@/lib/contacts/cedula-validator';
import { isValidEcuadorianMobile } from '@/lib/contacts/ecuador-mobile';
import { isValidContactEmail } from '@/lib/contacts/email-validation';
import { useCampanas } from '@/hooks/use-campanas';
import { checkVentasByCedula } from '@/lib/contacts/check-ventas';
import type { IntegratedContactLockState } from '@/lib/contacts/integration-lock';

interface ContactFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contact?: Contact | null;
  integrationLockState?: IntegratedContactLockState;
  contactTags?: ContactTag[];
  onSaved: () => void;
  /** Open an existing contact's detail view — used by the duplicate
   *  notice to jump to the contact that already owns this number. */
  onViewExisting?: (contactId: string) => void;
}

export function ContactForm({
  open,
  onOpenChange,
  contact,
  integrationLockState = 'unlocked',
  contactTags = [],
  onSaved,
  onViewExisting,
}: ContactFormProps) {
  const t = useTranslations('Contacts.form');
  const supabase = createClient();
  const { accountId } = useAuth();
  const isEdit = !!contact;
  const isLocked = isEdit && integrationLockState !== 'unlocked';

  const [name, setName] = useState('');
  const [nombreCompleto, setNombreCompleto] = useState('');
  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [identificacion, setIdentificacion] = useState('');
  const [identificacionError, setIdentificacionError] = useState('');
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [company, setCompany] = useState('');
  const [biometria, setBiometria] = useState(false);
  const [ordenVenta, setOrdenVenta] = useState('');
  const [estado, setEstado] = useState<ContactStatus>('En Progreso');
  const [saving, setSaving] = useState(false);

  // Duplicate-phone detection for NEW contacts. Exact and fuzzy
  // trunk-variant matches both block the save. The DB unique index
  // (migration 022) is the backstop for exact normalized matches.
  const [dupMatch, setDupMatch] = useState<
    { contact: ExistingContact; exact: boolean } | null
  >(null);
  const [checkingDup, setCheckingDup] = useState(false);

  const [tags, setTags] = useState<Tag[]>([]);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [loadingTags, setLoadingTags] = useState(false);
  const [campanaId, setCampanaId] = useState('');
  const { campanas, loading: loadingCampanas } = useCampanas();

  useEffect(() => {
    if (open) {
      setName(contact?.name ?? '');
      setNombreCompleto(contact?.nombre_completo ?? '');
      setPhone(contact?.phone ?? '');
      setPhoneError('');
      setIdentificacion(contact?.identificacion ?? '');
      setIdentificacionError('');
      setEmail(contact?.email ?? '');
      setEmailError('');
      setCompany(contact?.company ?? '');
      setBiometria(contact?.biometria ?? false);
      setOrdenVenta(contact?.orden_venta ?? '');
      setEstado(contact?.estado ?? 'En Progreso');
      setSelectedTagIds(contactTags.map((ct) => ct.tag_id));
      setCampanaId(contact?.campana_id ?? '');
      setDupMatch(null);
      fetchTags();
    }
  }, [open, contact]);

  // Validate on blur and check for duplicates on new contacts only.
  async function checkDuplicate() {
    const value = phone.trim();
    if (!value) {
      setDupMatch(null);
      return;
    }
    if (!validatePhone(value)) {
      setDupMatch(null);
      return;
    }
    if (isEdit || !accountId) return;
    setCheckingDup(true);
    try {
      const existing = await findExistingContact(supabase, accountId, value);
      setDupMatch(
        existing
          ? { contact: existing, exact: isExactMatch(existing, value) }
          : null,
      );
    } finally {
      setCheckingDup(false);
    }
  }
  const lastCheckedCedulaRef = useRef<string | null>(null);

  function validatePhone(value: string) {
    const valid = isValidEcuadorianMobile(value);
    setPhoneError(valid ? '' : t('phoneInvalid'));
    return valid;
  }

  function validateEmail(value: string) {
    const valid = !value.trim() || isValidContactEmail(value);
    setEmailError(valid ? '' : t('emailInvalid'));
    return valid;
  }

  function validateIdentificacion(value: string) {
    const trimmed = value.trim();
    if (!trimmed) {
      setIdentificacionError(t('identificacionRequired'));
      return false;
    }
    if (!validarIdentificacionEcuador(trimmed)) {
      setIdentificacionError(t('identificacionInvalid'));
      return false;
    }
    setIdentificacionError('');
    return true;
  }

  async function handleIdentificacionBlur(value: string) {
    const isValid = validateIdentificacion(value);
    if (!isValid) return;

    const trimmed = value.trim();
    if (lastCheckedCedulaRef.current === trimmed) return;
    lastCheckedCedulaRef.current = trimmed;

    const count = await checkVentasByCedula(trimmed);
    if (count && count > 0) {
      toast.warning(t('toastVentasPrevias', { cedula: trimmed, count }), {
        duration: 10000,
      });
    }
  }

  async function fetchTags() {
    setLoadingTags(true);
    const { data } = await supabase
      .from('tags')
      .select('*')
      .order('name');
    if (data) setTags(data);
    setLoadingTags(false);
  }

  function toggleTag(tagId: string) {
    setSelectedTagIds((prev) =>
      prev.includes(tagId)
        ? prev.filter((id) => id !== tagId)
        : [...prev, tagId]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isLocked) {
      toast.error(
        integrationLockState === 'locked'
          ? t('contactLocked')
          : t('lockStateUnavailable'),
      );
      return;
    }

    if (!validateEmail(email)) {
      toast.error(t('emailInvalid'));
      return;
    }

    if (!phone.trim()) {
      toast.error(t('phoneRequired'));
      return;
    }
    if (!validatePhone(phone)) {
      toast.error(t('phoneInvalid'));
      return;
    }

    if (!nombreCompleto.trim()) {
      toast.error(t('nombreCompletoRequired'));
      return;
    }

    if (!validateIdentificacion(identificacion)) {
      toast.error(identificacionError || t('identificacionInvalid'));
      return;
    }

    // Block a duplicate already found on blur before starting the save.
    if (!isEdit && dupMatch) {
      toast.error(t('toastConflict'));
      return;
    }

    setSaving(true);

    const selectedCampana = campanas.find((c) => c.id === campanaId) ?? null;

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) throw new Error('Not authenticated');
      if (!accountId) throw new Error('Your profile is not linked to an account.');

      if (!isEdit) {
        const existing = await findExistingContact(
          supabase,
          accountId,
          phone.trim(),
        );
        if (existing) {
          setDupMatch({
            contact: existing,
            exact: isExactMatch(existing, phone.trim()),
          });
          toast.error(t('toastConflict'));
          return;
        }
      }

      let contactId = contact?.id;
      const contactPayload = {
        name: name.trim() || null,
        nombre_completo: nombreCompleto.trim() || null,
        phone: phone.trim(),
        identificacion: identificacion.trim(),
        campana_id: campanaId || null,
        campana_nombre: selectedCampana?.name ?? (isEdit ? contact?.campana_nombre : null) ?? null,
        email: email.trim() || null,
        company: company.trim() || null,
        biometria,
        orden_venta: ordenVenta.trim() || null,
        estado,
      };

      if (isEdit && contactId) {
        const { data, error } = await supabase
          .from('contacts')
          .update({ ...contactPayload, updated_at: new Date().toISOString() })
          .eq('id', contactId)
          .select('id')
          .maybeSingle();
        if (error) throw error;
        if (!data) {
          toast.error(t('contactLocked'));
          return;
        }
        await recordAuditEvent({
          module: 'Contacto',
          recordId: contactId,
          operation: 'Actualizar',
          payload: contactPayload,
        }).catch((err) => console.error('[audit] contact update:', err));
      } else {
        const { data, error } = await supabase
          .from('contacts')
          .insert({
            user_id: user.id,
            account_id: accountId,
            ...contactPayload,
            origen: 'sistema',
          })
          .select('id')
          .single();
        if (error) throw error;
        contactId = data.id;
        const createdContactId = data.id;
        await recordAuditEvent({
          module: 'Contacto',
          recordId: createdContactId,
          operation: 'Crear',
          payload: contactPayload,
        }).catch((err) => console.error('[audit] contact create:', err));
      }

      // Sync tags
      if (contactId) {
        const existingTagIds = new Set(contactTags.map((tag) => tag.tag_id));
        const desiredTagIds = new Set(selectedTagIds);
        const toRemove = [...existingTagIds].filter((id) => !desiredTagIds.has(id));
        const toAdd = [...desiredTagIds].filter((id) => !existingTagIds.has(id));

        for (const tagId of toRemove) {
          await deleteContactTag(contactId, tagId);
        }
        for (const tagId of toAdd) {
          await addContactTag(contactId, tagId);
        }
      }

      toast.success(isEdit ? t('toastSuccessEdit') : t('toastSuccessAdd'));
      onOpenChange(false);
      onSaved();
    } catch (err: unknown) {
      // The unique index (migration 022) rejects a duplicate phone that
      // slipped past the on-blur check (race, or a format that
      // normalizes equal). Surface it as the friendly duplicate notice
      // and, for new contacts, point the user at the existing record.
      if (isUniqueViolation(err)) {
        toast.error(t('toastConflict'));
        if (!isEdit && accountId) {
          const existing = await findExistingContact(
            supabase,
            accountId,
            phone.trim(),
          );
          if (existing) setDupMatch({ contact: existing, exact: true });
        }
        return;
      }
      const message = err instanceof Error ? err.message : t('toastError');
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-popover border-border text-popover-foreground sm:max-w-md max-h-[85vh] flex flex-col p-0 gap-0">
        <DialogHeader className="px-6 pt-6 pb-2 shrink-0">
          <DialogTitle className="text-popover-foreground">
            {isEdit ? t('editTitle') : t('addTitle')}
          </DialogTitle>
          <DialogDescription className="text-muted-foreground">
            {isEdit
              ? t('editDesc')
              : t('addDesc')}
          </DialogDescription>
        </DialogHeader>

        {isLocked && (
          <div
            role="status"
            className="mx-6 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark-mode:text-amber-300"
          >
            {integrationLockState === 'locked'
              ? t('contactLocked')
              : t('lockStateUnavailable')}
          </div>
        )}

        <form
          id="contact-form"
          onSubmit={handleSubmit}
          noValidate
          className="overflow-y-auto px-6 py-4 flex-1 min-h-0"
        >
          <fieldset
            disabled={isLocked}
            className="min-w-0 space-y-4 border-0 p-0"
          >
          <div className="space-y-2">
            <Label htmlFor="cf-name" className="text-muted-foreground">
              {t('nameLabel')}
            </Label>
            <Input
              id="cf-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('namePlaceholder')}
              className="bg-muted border-border text-foreground placeholder:text-muted-foreground"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="cf-phone" className="text-muted-foreground">
              {t('phoneLabel')} <span className="text-red-400">*</span>
            </Label>
            <Input
              id="cf-phone"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                if (phoneError) setPhoneError('');
                if (dupMatch) setDupMatch(null);
              }}
              onBlur={checkDuplicate}
              placeholder={t('phonePlaceholder')}
              type="tel"
              inputMode="tel"
              aria-invalid={!!phoneError}
              className={`bg-muted border-border text-foreground placeholder:text-muted-foreground ${phoneError ? 'border-red-400' : ''}`}
            />
            {dupMatch ? (
              <div
                className="flex items-start gap-2 rounded-md border border-red-500/40 bg-red-500/10 px-2.5 py-2 text-xs text-red-300"
              >
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <div className="space-y-1">
                  <p>
                    {dupMatch.exact
                      ? t('dupExact')
                      : t('dupSimilar')}
                  </p>
                  {onViewExisting && (
                    <button
                      type="button"
                      onClick={() => onViewExisting(dupMatch.contact.id)}
                      className="font-medium underline underline-offset-2 hover:no-underline"
                    >
                      {t('viewExisting', { name: dupMatch.contact.name || dupMatch.contact.phone })}
                    </button>
                  )}
                </div>
              </div>
            ) : phoneError ? (
              <p className="text-xs text-red-400">{phoneError}</p>
            ) : (
              <p className="text-xs text-muted-foreground">
                {t('phoneHint')}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="cf-identificacion" className="text-muted-foreground">
              {t('identificacionLabel')} <span className="text-red-400">*</span>
            </Label>
            <Input
              id="cf-identificacion"
              value={identificacion}
              onChange={(e) => {
                setIdentificacion(e.target.value);
                if (identificacionError) setIdentificacionError('');
              }}
              onBlur={(e) => handleIdentificacionBlur(e.target.value)}
              placeholder={t('identificacionPlaceholder')}
              maxLength={13}
              inputMode="numeric"
              className="bg-muted border-border text-foreground placeholder:text-muted-foreground"
            />
            {identificacionError ? (
              <p className="text-xs text-red-400">{identificacionError}</p>
            ) : (
              <p className="text-xs text-muted-foreground">
                {t('identificacionHint')}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="cf-nombre-completo" className="text-muted-foreground">
              {t('nombreCompletoLabel')} <span className="text-red-400">*</span>
            </Label>
            <Input
              id="cf-nombre-completo"
              value={nombreCompleto}
              onChange={(e) => setNombreCompleto(e.target.value)}
              placeholder={t('nombreCompletoPlaceholder')}
              className="bg-muted border-border text-foreground placeholder:text-muted-foreground"
            />
            <p className="text-xs text-muted-foreground">{t('nombreCompletoHint')}</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="cf-email" className="text-muted-foreground">
              {t('emailLabel')}
            </Label>
            <Input
              id="cf-email"
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (emailError) setEmailError('');
              }}
              onBlur={(e) => validateEmail(e.target.value)}
              aria-invalid={!!emailError}
              placeholder={t('emailPlaceholder')}
              className={`bg-muted border-border text-foreground placeholder:text-muted-foreground ${emailError ? 'border-red-400' : ''}`}
            />
            {emailError && (
              <p className="text-xs text-red-400">{emailError}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="cf-company" className="text-muted-foreground">
              {t('companyLabel')}
            </Label>
            <Input
              id="cf-company"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder={t('companyPlaceholder')}
              className="bg-muted border-border text-foreground placeholder:text-muted-foreground"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cf-campana" className="text-muted-foreground">
              {t('campanaLabel')}
            </Label>
            <select
              id="cf-campana"
              value={campanaId}
              onChange={(e) => setCampanaId(e.target.value)}
              disabled={loadingCampanas}
              className="w-full h-9 rounded-md border border-border bg-muted px-3 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-60"
            >
              <option value="">{t('campanaNone')}</option>
              {campanas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {loadingCampanas && (
              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                <Loader2 className="size-3 animate-spin" />
                {t('loadingCampanas')}
              </p>
            )}
          </div>
          {SHOW_LEGACY_CONTACT_FIELDS && (
            <>
              <div className="space-y-2">
                <Label htmlFor="cf-orden-venta" className="text-muted-foreground">
                  {t('ordenVentaLabel')}
                </Label>
                <Input
                  id="cf-orden-venta"
                  value={ordenVenta}
                  onChange={(e) => setOrdenVenta(e.target.value)}
                  placeholder={t('ordenVentaPlaceholder')}
                  className="bg-muted border-border text-foreground placeholder:text-muted-foreground"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="cf-estado" className="text-muted-foreground">
                  {t('estadoLabel')}
                </Label>
                <select
                  id="cf-estado"
                  value={estado}
                  onChange={(e) => setEstado(e.target.value as ContactStatus)}
                  className="w-full h-9 rounded-md border border-border bg-muted px-3 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  {CONTACT_STATUS_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2.5">
                <Checkbox
                  id="cf-biometria"
                  checked={biometria}
                  onCheckedChange={(checked) => setBiometria(checked === true)}
                />
                <Label htmlFor="cf-biometria" className="text-muted-foreground cursor-pointer">
                  {t('biometriaLabel')}
                </Label>
              </div>
            </>
          )}
          <div className="space-y-2">
            <Label className="text-muted-foreground">{t('tagsLabel')}</Label>
            {loadingTags ? (
              <div className="flex items-center gap-2 text-muted-foreground text-sm">
                <Loader2 className="size-3 animate-spin" />
                {t('loadingTags')}
              </div>
            ) : tags.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {t('noTagsAvailable')}
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tag) => {
                  const selected = selectedTagIds.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => toggleTag(tag.id)}
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors cursor-pointer ${
                        selected
                          ? 'ring-2 ring-primary ring-offset-1 ring-offset-border'
                          : 'opacity-60 hover:opacity-100'
                      }`}
                      style={{
                        backgroundColor: tag.color + '20',
                        color: tag.color,
                        borderColor: tag.color,
                      }}
                    >
                      {tag.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          </fieldset>
        </form>
        <DialogFooter className="mx-0 mb-0 px-6 py-4 border-t border-border rounded-b-xl shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="border-border text-muted-foreground hover:bg-muted"
          >
            {t('cancel')}
          </Button>
          <Button
            type="submit"
            form="contact-form"
            disabled={
              isLocked ||
              saving ||
              checkingDup ||
              !!identificacionError ||
              (!isEdit && !!dupMatch)
            }
            className="bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            {saving && <Loader2 className="size-4 animate-spin" />}
            {isEdit ? t('update') : t('create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
