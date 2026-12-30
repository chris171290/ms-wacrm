import { parsePhoneNumberFromString } from "libphonenumber-js";
// Server-only. Crea el cliente (Person) y la venta (Opportunity) en
// Twenty cuando un deal se marca como ganado.

const TWENTY_BASE_URL = "https://ecufonemire.majoissolutions.com";

function authHeaders() {
  const token = process.env.MAJOIS_CRM_API_TOKEN;
  if (!token) throw new Error("MAJOIS_CRM_API_TOKEN no está configurado");
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

// TODO: confirmar valores exactos — solo "EFECTIVO" está verificado
// contra un registro real de Twenty.
const FORMA_PAGO_TO_TWENTY: Record<string, string> = {
  "Efectivo": "EFECTIVO",
  "Tarjeta de crédito/débito": "OTROS",
  "Transferencia bancaria": "ENTIDAD_BANCARIA",
};

export function mapFormaDePago(value: string | null | undefined) {
  if (!value) return null;
  return FORMA_PAGO_TO_TWENTY[value] ?? null;
}

function extractLatLng(mapsLink: string | null | undefined) {
  if (!mapsLink) return { lat: null, lng: null };
  const at = mapsLink.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (at) return { lat: Number(at[1]), lng: Number(at[2]) };
  const q = mapsLink.match(/[?&]q=(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (q) return { lat: Number(q[1]), lng: Number(q[2]) };
  return { lat: null, lng: null };
}

function splitName(fullName: string) {
  const parts = fullName.trim().split(/\s+/);
  return parts.length === 1
    ? { firstName: parts[0], lastName: "" }
    : { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

// Twenty valida el teléfono con el código de país separado del número
// nacional, no como un solo string. Si no se puede parsear de forma
// confiable, es más seguro mandarlo vacío que mandar algo inválido
// y tumbar la creación del cliente.
const EMPTY_PHONE = { number: "", countryCode: "", callingCode: "" };

function parsePhone(phone: string | null | undefined) {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (!digits) return EMPTY_PHONE;

  // Acepta los dos formatos que existen en los contactos:
  //  - internacional sin "+": 593992273539 (WhatsApp)
  //  - nacional ecuatoriano: 0992273539 o 992273539 (captura manual)
  // Si es corto (hasta 10 dígitos) casi seguro es nacional, así que se
  // prueba primero con Ecuador para no confundir 992273539 con un
  // número de otro país.
  const candidates =
    digits.length <= 10
      ? [parsePhoneNumberFromString(digits, "EC"), parsePhoneNumberFromString(`+${digits}`)]
      : [parsePhoneNumberFromString(`+${digits}`), parsePhoneNumberFromString(digits, "EC")];

  const parsed = candidates.find((p) => p?.isValid());
  if (!parsed) {
    // Se envía vacío (Twenty rechaza con 400 los teléfonos inválidos),
    // pero ahora queda registro para poder corregir el contacto.
    console.warn(`[twenty] teléfono no válido, se envía vacío: "${phone}"`);
    return EMPTY_PHONE;
  }
  return {
    number: parsed.nationalNumber,          // "992273539"
    countryCode: parsed.country ?? "",      // "EC"
    callingCode: `+${parsed.countryCallingCode}`, // "+593"
  };
}

function buildTwentyPhone(phone: string | null | undefined) {
  const parsed = parsePhone(phone);
  return {
    primaryPhoneNumber: parsed.number,
    primaryPhoneCountryCode: parsed.countryCode,
    primaryPhoneCallingCode: parsed.callingCode,
    additionalPhones: [],
  };
}

function buildDireccionCliente(direccionCompleta?: string | null, googleMapsLink?: string | null) {
  const { lat, lng } = extractLatLng(googleMapsLink);
  return {
    addressStreet1: direccionCompleta ?? "",
    addressStreet2: "",
    addressCity: "",
    addressPostcode: "",
    addressState: "",
    addressCountry: "Ecuador",
    addressLat: lat,
    addressLng: lng,
  };
}

export interface CreatePersonInput {
  name: string;
  identificacion: string;
  phone?: string | null;
  email?: string | null;
  mesh?: boolean | null;
  formaDePago?: string | null;
  direccionCompleta?: string | null;
  googleMapsLink?: string | null;
}

// // Busca un Person existente en Twenty por cédula (ci). Si ya existe,
// // evita crear un cliente duplicado cada vez que se marca una venta
// // como ganada para la misma persona.
// export async function findTwentyPersonByCi(ci: string): Promise<{ id: string } | null> {
//   const filter = `ci[eq]:"${ci}"`;
//   const url = `${TWENTY_BASE_URL}/rest/people?filter=${encodeURIComponent(filter)}`;

//   const res = await fetch(url, { method: "GET", headers: authHeaders() });
//   if (!res.ok) {
//     throw new Error(`Majois CRM: error al buscar persona (${res.status}): ${await res.text().catch(() => "")}`);
//   }

//   const json = await res.json();
//   const person = json?.data?.people?.[0];
//   return person?.id ? { id: person.id } : null;
// }

// Twenty rechazó el registro por un índice único (p. ej. correo repetido).
class TwentyDuplicateError extends Error {}

function sanitizeFilterValue(value: string) {
  return value.replace(/"/g, "").trim();
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function queryTwentyPeople(filter: string): Promise<any[]> {
  const url = `${TWENTY_BASE_URL}/rest/people?filter=${encodeURIComponent(filter)}`;
  const res = await fetch(url, { method: "GET", headers: authHeaders() });
  if (!res.ok) {
    throw new Error(`Twenty: error al buscar persona (${res.status}): ${await res.text().catch(() => "")}`);
  }
  const json = await res.json();
  return json?.data?.people ?? [];
}

export async function findTwentyPersonByCi(ci: string): Promise<{ id: string } | null> {
  const value = sanitizeFilterValue(ci);
  if (!value) return null;
  const people = await queryTwentyPeople(`ci[eq]:"${value}"`);
  return people[0]?.id ? { id: people[0].id } : null;
}

// Si esta búsqueda falla (sintaxis, red), no debe tumbar la integración:
// se registra y se sigue como si no hubiera coincidencia por correo.
export async function findTwentyPersonByEmail(email: string): Promise<{ id: string } | null> {
  const value = sanitizeFilterValue(email).toLowerCase();
  if (!value) return null;
  try {
    const people = await queryTwentyPeople(`emails.primaryEmail[ilike]:"${value}"`);
    const match = people.find(
      (p) => String(p?.emails?.primaryEmail ?? "").toLowerCase() === value,
    );
    return match?.id ? { id: match.id } : null;
  } catch (err) {
    console.warn("[twenty] búsqueda de persona por correo falló:", err);
    return null;
  }
}

async function findExistingTwentyPerson(input: CreatePersonInput) {
  const byCi = await findTwentyPersonByCi(input.identificacion);
  if (byCi) return byCi;
  return input.email ? findTwentyPersonByEmail(input.email) : null;
}


export async function createTwentyPerson(input: CreatePersonInput) {
  const { firstName, lastName } = splitName(input.name);
  const body = {
    name: { firstName, lastName },
    ci: input.identificacion,
    emails: { primaryEmail: input.email ?? "", additionalEmails: [] },
    phones: buildTwentyPhone(input.phone),
    mesh: input.mesh ?? null,
    direccionDeCliente: buildDireccionCliente(input.direccionCompleta, input.googleMapsLink),
    cargaMasiva: false,
    estado: "CLIENTE_ACTIVO"
  };

  const res = await fetch(`${TWENTY_BASE_URL}/rest/people`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const message = `Majois CRM: error al crear persona (${res.status}): ${text}`;
    if (res.status === 400 && /duplicate/i.test(text)) throw new TwentyDuplicateError(message);
    throw new Error(message);
  }

  const json = await res.json();
  const person = json?.data?.createPerson ?? json;
  if (!person?.id) throw new Error("Majois CRM: persona creada sin id en la respuesta");
  return person as { id: string };
}


// Punto de entrada que usa mark-won: busca primero, crea solo si no existe.
export async function findOrCreateTwentyPerson(input: CreatePersonInput): Promise<{ id: string }> {
  const existing = await findExistingTwentyPerson(input);
  if (existing) return existing;

  try {
    return await createTwentyPerson(input);
  } catch (err) {
    // Twenty dice que ya existe por un índice que la búsqueda no cubrió:
    // se vuelve a buscar y, si aparece, se reutiliza en vez de fallar.
    if (err instanceof TwentyDuplicateError) {
      const again = await findExistingTwentyPerson(input);
      if (again) return again;
      console.error(
        `[twenty] persona duplicada pero no se encontró por cédula "${input.identificacion}" ni correo "${input.email ?? ""}"`,
      );
    }
    throw err;
  }
}

export interface CreateOpportunityInput {
  contactName: string;
  pointOfContactId: string;
  productoId: string;
  amount: number;
  currency: string;
  formaDePago: string;
  icc?: string | null;
  mesh?: boolean | null;
  direccionCompleta: string;
  googleMapsLink?: string | null;
  ordenDeVenta: string;
  ownerId: string;
  tipoDeVenta: string;
  operadora: string;
  fechaAlta: string;
  ci: string;
  contactPhone: string;
  celularAsignado?: string | null;
  salesExecutiveName: string;
}

export class TwentyInvoiceSyncError extends Error {
  constructor(
    message: string,
    readonly rollbackFailed = false,
  ) {
    super(message);
    this.name = "TwentyInvoiceSyncError";
  }
}

interface TwentyInvoice {
  id: string;
  ordenDeVenta: string | null;
  name: string | null;
  ci: string | null;
  ejecutivoDeVentas: string | null;
  formaDePago: string | null;
  monto: { amountMicros: number };
  nombreDelContacto: string | null;
  supervisorDeVentas: string | null;
  telefono: TwentyPhone;
  telefonoAsignado: TwentyPhone;
}

interface TwentyPhone {
  primaryPhoneNumber: string | null;
  primaryPhoneCountryCode?: string | null;
  primaryPhoneCallingCode?: string | null;
  additionalPhones?: unknown[];
}

interface TwentyInvoicePatch {
  ordenDeVenta?: string | null;
  name?: string | null;
  ci?: string | null;
  ejecutivoDeVentas?: string | null;
  formaDePago?: string | null;
  monto?: { amountMicros: number };
  nombreDelContacto?: string | null;
  supervisorDeVentas?: string | null;
  telefono?: TwentyPhone;
  telefonoAsignado?: TwentyPhone;
}

async function patchTwentyInvoice(id: string, fields: TwentyInvoicePatch) {
  const res = await fetch(`${TWENTY_BASE_URL}/rest/facturas/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(fields),
  });
  if (!res.ok) {
    throw new Error(
      `Majois CRM: error al actualizar factura ${id} (${res.status}): ${await res.text().catch(() => "")}`,
    );
  }
}

export async function deleteTwentyOpportunity(opportunityId: string): Promise<void> {
  const filter = `ventaRelacionadaId[eq]:"${sanitizeFilterValue(opportunityId)}"`;
  const invoicesRes = await fetch(
    `${TWENTY_BASE_URL}/rest/facturas?filter=${encodeURIComponent(filter)}`,
    { method: "GET", headers: authHeaders(), cache: "no-store" },
  );
  if (!invoicesRes.ok) {
    throw new Error(
      `Majois CRM: error al buscar facturas de la oportunidad (${invoicesRes.status}): ${await invoicesRes.text().catch(() => "")}`,
    );
  }

  const invoicesJson = await invoicesRes.json();
  const invoices = invoicesJson?.data?.facturas;
  if (!Array.isArray(invoices)) {
    throw new Error("Majois CRM: respuesta inválida al buscar facturas de la oportunidad");
  }

  for (const invoice of invoices) {
    if (!invoice?.id || typeof invoice.id !== "string") {
      throw new Error("Majois CRM: factura relacionada con id inválido");
    }
    const res = await fetch(
      `${TWENTY_BASE_URL}/rest/facturas/${encodeURIComponent(invoice.id)}`,
      { method: "DELETE", headers: authHeaders() },
    );
    if (!res.ok && res.status !== 404) {
      throw new Error(
        `Majois CRM: error al eliminar factura ${invoice.id} (${res.status}): ${await res.text().catch(() => "")}`,
      );
    }
  }

  const opportunityRes = await fetch(
    `${TWENTY_BASE_URL}/rest/opportunities/${encodeURIComponent(opportunityId)}`,
    { method: "DELETE", headers: authHeaders() },
  );
  if (!opportunityRes.ok && opportunityRes.status !== 404) {
    throw new Error(
      `Majois CRM: error al eliminar oportunidad ${opportunityId} (${opportunityRes.status}): ${await opportunityRes.text().catch(() => "")}`,
    );
  }
}

function buildTwentyInvoiceChanges(
  invoice: TwentyInvoice,
  input: CreateOpportunityInput,
): { changes: TwentyInvoicePatch; previous: TwentyInvoicePatch } {
  const changes: TwentyInvoicePatch = {};
  const previous: TwentyInvoicePatch = {};
  const setIfChanged = <K extends keyof TwentyInvoicePatch>(
    key: K,
    current: TwentyInvoice[K],
    next: TwentyInvoicePatch[K],
  ) => {
    if (current !== next) {
      Object.assign(changes, { [key]: next });
      Object.assign(previous, { [key]: current });
    }
  };

  const ordenDeVenta = input.ordenDeVenta;
  const formaDePago = mapFormaDePago(input.formaDePago);
  const amountMicros = Math.round(input.amount * 1_000_000);
  const telefono = buildTwentyPhone(input.contactPhone);
  const telefonoAsignado = buildTwentyPhone(input.celularAsignado);
  const supervisorDeVentas = "Alfredo Pinto";

  setIfChanged("ordenDeVenta", invoice.ordenDeVenta, ordenDeVenta);
  setIfChanged("name", invoice.name, input.contactName);
  setIfChanged("ci", invoice.ci, input.ci);
  setIfChanged("ejecutivoDeVentas", invoice.ejecutivoDeVentas, input.salesExecutiveName);
  setIfChanged("formaDePago", invoice.formaDePago, formaDePago);
  if (invoice.monto.amountMicros !== amountMicros) {
    changes.monto = { amountMicros };
    previous.monto = { amountMicros: invoice.monto.amountMicros };
  }
  setIfChanged("nombreDelContacto", invoice.nombreDelContacto, input.contactName);
  setIfChanged("supervisorDeVentas", invoice.supervisorDeVentas, supervisorDeVentas);
  if (
    invoice.telefono.primaryPhoneNumber !== telefono.primaryPhoneNumber ||
    invoice.telefono.primaryPhoneCountryCode !== telefono.primaryPhoneCountryCode ||
    invoice.telefono.primaryPhoneCallingCode !== telefono.primaryPhoneCallingCode
  ) {
    changes.telefono = telefono;
    previous.telefono = {
      primaryPhoneNumber: invoice.telefono.primaryPhoneNumber,
      primaryPhoneCountryCode: invoice.telefono.primaryPhoneCountryCode,
      primaryPhoneCallingCode: invoice.telefono.primaryPhoneCallingCode,
      additionalPhones: invoice.telefono.additionalPhones,
    };
  }
  if (
    invoice.telefonoAsignado.primaryPhoneNumber !== telefonoAsignado.primaryPhoneNumber ||
    invoice.telefonoAsignado.primaryPhoneCountryCode !== telefonoAsignado.primaryPhoneCountryCode ||
    invoice.telefonoAsignado.primaryPhoneCallingCode !== telefonoAsignado.primaryPhoneCallingCode
  ) {
    changes.telefonoAsignado = telefonoAsignado;
    previous.telefonoAsignado = {
      primaryPhoneNumber: invoice.telefonoAsignado.primaryPhoneNumber,
      primaryPhoneCountryCode: invoice.telefonoAsignado.primaryPhoneCountryCode,
      primaryPhoneCallingCode: invoice.telefonoAsignado.primaryPhoneCallingCode,
      additionalPhones: invoice.telefonoAsignado.additionalPhones,
    };
  }

  return { changes, previous };
}

async function syncTwentyInvoices(opportunityId: string, input: CreateOpportunityInput) {
  const filter = `ventaRelacionadaId[eq]:"${sanitizeFilterValue(opportunityId)}"`;
  let invoices: TwentyInvoice[];

  try {
    const res = await fetch(
      `${TWENTY_BASE_URL}/rest/facturas?filter=${encodeURIComponent(filter)}`,
      { method: "GET", headers: authHeaders(), cache: "no-store" },
    );
    if (!res.ok) {
      throw new Error(
        `Majois CRM: error al buscar facturas de la oportunidad (${res.status}): ${await res.text().catch(() => "")}`,
      );
    }

    const json = await res.json();
    const records = json?.data?.facturas;
    if (!Array.isArray(records)) {
      throw new Error("Majois CRM: respuesta inválida al buscar facturas de la oportunidad");
    }
    if (
      records.some(
        (invoice) =>
          !invoice?.id ||
          !Object.prototype.hasOwnProperty.call(invoice, "ordenDeVenta") ||
          !Object.prototype.hasOwnProperty.call(invoice, "name") ||
          !Object.prototype.hasOwnProperty.call(invoice, "ci") ||
          !Object.prototype.hasOwnProperty.call(invoice, "ejecutivoDeVentas") ||
          !Object.prototype.hasOwnProperty.call(invoice, "formaDePago") ||
          !Object.prototype.hasOwnProperty.call(invoice, "monto") ||
          !Object.prototype.hasOwnProperty.call(invoice, "nombreDelContacto") ||
          !Object.prototype.hasOwnProperty.call(invoice, "supervisorDeVentas") ||
          !Object.prototype.hasOwnProperty.call(invoice, "telefono") ||
          !Object.prototype.hasOwnProperty.call(invoice, "telefonoAsignado") ||
          ["ordenDeVenta", "name", "ci", "ejecutivoDeVentas", "formaDePago", "nombreDelContacto", "supervisorDeVentas"].some(
            (field) =>
              invoice[field] !== null && typeof invoice[field] !== "string",
          ) ||
          !invoice.monto ||
          typeof invoice.monto.amountMicros !== "number" ||
          !Number.isFinite(invoice.monto.amountMicros) ||
          !invoice.telefono ||
          (invoice.telefono.primaryPhoneNumber !== null &&
            typeof invoice.telefono.primaryPhoneNumber !== "string") ||
          !invoice.telefonoAsignado ||
          (invoice.telefonoAsignado.primaryPhoneNumber !== null &&
            typeof invoice.telefonoAsignado.primaryPhoneNumber !== "string"),
      )
    ) {
      throw new Error("Majois CRM: factura con campos incompletos o inválidos");
    }
    invoices = records;
  } catch (error) {
    throw new TwentyInvoiceSyncError(
      `Majois CRM: no se pudieron consultar las facturas relacionadas: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const updated: { id: string; previous: TwentyInvoicePatch }[] = [];
  try {
    for (const invoice of invoices) {
      const { changes, previous } = buildTwentyInvoiceChanges(invoice, input);
      if (Object.keys(changes).length === 0) continue;
      updated.push({ id: invoice.id, previous });
      await patchTwentyInvoice(invoice.id, changes);
    }
  } catch (error) {
    const rollbackErrors: string[] = [];
    for (const invoice of updated.reverse()) {
      try {
        await patchTwentyInvoice(invoice.id, invoice.previous);
      } catch (rollbackError) {
        rollbackErrors.push(
          rollbackError instanceof Error ? rollbackError.message : String(rollbackError),
        );
      }
    }

    const failure = error instanceof Error ? error.message : String(error);
    const rollbackFailed = rollbackErrors.length > 0;
    const rollbackMessage = rollbackFailed
      ? `No se pudieron revertir todas las facturas: ${rollbackErrors.join("; ")}`
      : "Se revirtieron las facturas actualizadas en este intento.";
    throw new TwentyInvoiceSyncError(
      `Majois CRM: falló la actualización de facturas (${failure}). ${rollbackMessage}`,
      rollbackFailed,
    );
  }
}

function meshToTwentyText(mesh: boolean | null | undefined): "SI" | "NO" | null {
  if (mesh === null || mesh === undefined) return null;
  return mesh ? "SI" : "NO";
}

export async function findTwentyWorkspaceMemberByEmail(
  email: string,
): Promise<{ id: string; name: string } | null> {
  const filter = `userEmail[eq]:"${email}"`;
  const url = `${TWENTY_BASE_URL}/rest/workspaceMembers?filter=${encodeURIComponent(filter)}`;

  const res = await fetch(url, { method: "GET", headers: authHeaders() });
  if (!res.ok) {
    throw new Error(`Majois CRM: error al buscar el usuario del espacio de trabajo (${res.status}): ${await res.text().catch(() => "")}`);
  }

  const json = await res.json();
  const member = json?.data?.workspaceMembers?.[0];
  if (!member?.id) return null;
  const firstName = String(member.name?.firstName ?? "").trim();
  const lastName = String(member.name?.lastName ?? "").trim();
  const name = [firstName, lastName].filter(Boolean).join(" ");
  if (!name) {
    throw new Error("Majois CRM: el usuario asignado no tiene nombre y apellido configurados");
  }
  return { id: member.id, name };
}


/** Campos de la venta que viajan a Twenty, tanto al crear como al actualizar. */
function buildOpportunityFields(input: CreateOpportunityInput) {
  const formaDePago = mapFormaDePago(input.formaDePago);
  const tipoDeVenta = mapTipoVenta(input.tipoDeVenta);
  const operadora = mapOperadora(input.operadora);

  const unmapped = [
    !formaDePago && `formaDePago "${input.formaDePago}"`,
    !tipoDeVenta && `tipoDeVenta "${input.tipoDeVenta}"`,
    !operadora && `operadora "${input.operadora}"`,
  ].filter(Boolean);
  if (unmapped.length > 0) {
    throw new Error(`Majois CRM: valores sin mapeo: ${unmapped.join(", ")}`);
  }

  return {
    name: input.contactName,
    nombreDelContacto: input.contactName,
    pointOfContactId: input.pointOfContactId,
    productoId: input.productoId,
    amount: { amountMicros: Math.round(input.amount * 1_000_000), currencyCode: input.currency },
    formaDePago,
    icc: { blocknote: null, markdown: input.icc ?? "" },
    mesh: meshToTwentyText(input.mesh),
    direccionCliente: buildDireccionCliente(input.direccionCompleta, input.googleMapsLink),
    ordenDeVenta: input.ordenDeVenta ?? null,
    ownerId: input.ownerId ?? null,
    fechaAltaEInstalacion: input.fechaAlta ?? null,
    tipoDeVenta,
    operadora,
    telefono: buildTwentyPhone(input.contactPhone),
    celularAsignado: input.celularAsignado?.trim() || null,
    ci: input.ci,
  };
}

export async function createTwentyOpportunity(input: CreateOpportunityInput) {
  const body = {
    ...buildOpportunityFields(input),
    // Solo al CREAR: después de la integración, estos campos los maneja Twenty.
    equipo: "CALL_CENTER_NORTE",
    stage: "FINALIZADO", // TODO: confirmar que este es el stage correcto para "ganado"
    cargaMasiva: false,
  };

  const res = await fetch(`${TWENTY_BASE_URL}/rest/opportunities`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`Majois CRM: error al crear oportunidad (${res.status}): ${await res.text().catch(() => "")}`);
  }
  const json = await res.json();
  const opportunity = json?.data?.createOpportunity ?? json;
  if (!opportunity?.id) throw new Error("Majois CRM: oportunidad creada sin id en la respuesta");
  return opportunity as { id: string };
}

/**
 * Re-sincroniza una oportunidad que ya existe (deal desbloqueado y vuelto a
 * marcar como ganado). Devuelve null si Twenty ya no la tiene (404), para que
 * el llamador la cree de nuevo.
 *
 * No envía `stage`, `equipo` ni `cargaMasiva`: tras la integración el
 * seguimiento ocurre en Twenty y no debe pisarse.
 */
export async function updateTwentyOpportunity(
  id: string,
  input: CreateOpportunityInput,
): Promise<{ id: string } | null> {
  const fields = buildOpportunityFields(input);
  await syncTwentyInvoices(id, input);

  const res = await fetch(`${TWENTY_BASE_URL}/rest/opportunities/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(fields),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`Majois CRM: error al actualizar oportunidad (${res.status}): ${await res.text().catch(() => "")}`);
  }
  const json = await res.json().catch(() => ({}));
  const opportunity = json?.data?.updateOpportunity ?? json;
  return { id: (opportunity?.id as string | undefined) ?? id };
}

function todayInEcuador(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Guayaquil",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

// Mismo patrón que formaDePago: enum de texto en Twenty. Puse el
// valor más probable (mayúsculas, sin tildes, snake_case) siguiendo
// la convención que ya vimos en EFECTIVO/ENTIDAD_BANCARIA/OTROS y
// SI/NO — TODO: confirmar contra el error 400 de Twenty si no coincide.
const TIPO_VENTA_TO_TWENTY: Record<string, string> = {
  "Línea Nueva": "LINEA_NUEVA",
  "Portabilidad Prepago": "PORTABILIDAD_PREPAGO",
  "Portabilidad Pospago": "PORTABILIDAD_POSPAGO",
  "Migración": "MIGRACION",
};

const OPERADORA_TO_TWENTY: Record<string, string> = {
  "Claro": "CLARO",
  "Movistar": "MOVISTAR",
  "CNT": "CNT",
  "Tuenti": "TUENTI",
  "Tigo": "TIGO",
};

export function mapTipoVenta(value: string | null | undefined) {
  if (!value) return null;
  const mapped = TIPO_VENTA_TO_TWENTY[value];
  if (!mapped) throw new Error(`Majois CRM: tipo de venta sin mapeo: "${value}"`);
  return mapped;
}

export function mapOperadora(value: string | null | undefined) {
  if (!value) return null;
  const mapped = OPERADORA_TO_TWENTY[value];
  if (!mapped) throw new Error(`Majois CRM: operadora sin mapeo: "${value}"`);
  return mapped;
}

// Busca en Twenty el anuncio por su id de Meta (source_id del referral) y
// devuelve la campaña relacionada. depth=1 hace que Twenty anide la campaña
// dentro del anuncio.
export async function findTwentyCampanaByAdId(
  sourceId: string,
): Promise<{ id: string; name: string } | null> {
  // Los ids de anuncios de Meta son numéricos. Cualquier otra cosa se
  // descarta para no meter texto arbitrario dentro del filtro.
  if (!/^\d+$/.test(sourceId)) return null;

  const filter = `metaId[eq]:"${sourceId}"`;
  const url = `${TWENTY_BASE_URL}/rest/anuncios?filter=${encodeURIComponent(filter)}&depth=1`;

  const res = await fetch(url, {
    method: "GET",
    headers: authHeaders(),
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) {
    throw new Error(`Majois CRM: error al buscar anuncio (${res.status}): ${await res.text().catch(() => "")}`);
  }

  const json = await res.json();
  const campana = json?.data?.anuncios?.[0]?.campana;
  if (!campana?.id) return null;
  return { id: campana.id, name: String(campana.name ?? "").trim() };
}