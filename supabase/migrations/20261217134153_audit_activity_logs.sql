-- Append-only audit trail for contacts and deals.

CREATE TABLE IF NOT EXISTS audit_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  user_name TEXT,
  ip_address TEXT,
  module TEXT NOT NULL CHECK (module IN ('Contacto', 'Deal')),
  record_id UUID NOT NULL,
  sales_order TEXT,
  operation TEXT NOT NULL CHECK (operation IN ('Crear', 'Actualizar', 'Eliminar', 'Integrar', 'Desbloquear')),
  payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_activity_logs_account_created
  ON audit_activity_logs(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_activity_logs_filters
  ON audit_activity_logs(account_id, module, operation, record_id, sales_order);

ALTER TABLE audit_activity_logs ENABLE ROW LEVEL SECURITY;
GRANT INSERT, SELECT ON audit_activity_logs TO authenticated;
REVOKE UPDATE, DELETE ON audit_activity_logs FROM authenticated, anon;

DROP POLICY IF EXISTS "audit logs server insert" ON audit_activity_logs;
CREATE POLICY "audit logs server insert" ON audit_activity_logs
  FOR INSERT WITH CHECK (
    auth.uid() IS NOT NULL
    AND auth.uid() = user_id
  );

DROP POLICY IF EXISTS "audit logs admin read" ON audit_activity_logs;
DROP POLICY IF EXISTS "audit logs owner read" ON audit_activity_logs;
CREATE POLICY "audit logs owner read" ON audit_activity_logs
  FOR SELECT USING (
    is_account_member(account_id, 'owner')
  );

DROP POLICY IF EXISTS "audit logs no insert" ON audit_activity_logs;
DROP POLICY IF EXISTS "audit logs no update" ON audit_activity_logs;
DROP POLICY IF EXISTS "audit logs no delete" ON audit_activity_logs;

CREATE OR REPLACE FUNCTION audit_record_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account_id UUID;
  v_user_id UUID;
  v_user_name TEXT;
  v_module TEXT;
  v_record_id UUID;
  v_sales_order TEXT;
  v_operation TEXT;
  v_payload JSONB;
  v_row JSONB;
  v_old_row JSONB;
  v_key TEXT;
  v_changed JSONB := '{}'::JSONB;
  v_peer TEXT;
BEGIN
  IF TG_TABLE_NAME = 'contacts' THEN
    v_module := 'Contacto';
    v_row := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
    v_record_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
    v_account_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.account_id ELSE NEW.account_id END;
    v_user_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
  ELSE
    v_module := 'Deal';
    v_row := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
    v_record_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
    v_account_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.account_id ELSE NEW.account_id END;
    v_user_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
    v_sales_order := CASE WHEN TG_OP = 'DELETE' THEN OLD.orden_de_venta ELSE NEW.orden_de_venta END;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    v_user_id := auth.uid();
  END IF;

  SELECT COALESCE(p.full_name, p.email)
    INTO v_user_name
  FROM profiles p
  WHERE p.user_id = v_user_id
  LIMIT 1;

  IF TG_OP = 'INSERT' THEN
    v_operation := 'Crear';
    v_payload := v_row;
  ELSIF TG_OP = 'DELETE' THEN
    v_operation := 'Eliminar';
    v_payload := NULL;
  ELSE
    v_old_row := to_jsonb(OLD);
    v_row := to_jsonb(NEW);

    -- The mark-won endpoint records integration server-side with the
    -- real forwarded client IP. Avoid producing a duplicate trigger row.
    IF v_module = 'Deal'
       AND OLD.esta_integrado IS DISTINCT FROM NEW.esta_integrado
       AND NEW.esta_integrado = TRUE THEN
      RETURN NEW;
    END IF;

    FOR v_key IN SELECT jsonb_object_keys(v_row - 'updated_at')
    LOOP
      IF v_old_row -> v_key IS DISTINCT FROM v_row -> v_key THEN
        v_changed := v_changed || jsonb_build_object(
          v_key,
          jsonb_build_object('before', v_old_row -> v_key, 'after', v_row -> v_key)
        );
      END IF;
    END LOOP;

    IF v_module = 'Deal'
       AND (OLD.esta_integrado IS DISTINCT FROM NEW.esta_integrado)
       AND NEW.esta_integrado = FALSE THEN
      v_operation := 'Desbloquear';
    ELSIF v_module = 'Deal'
       AND (OLD.esta_integrado IS DISTINCT FROM NEW.esta_integrado)
       AND NEW.esta_integrado = TRUE THEN
      v_operation := 'Integrar';
    ELSE
      v_operation := 'Actualizar';
    END IF;
    v_payload := v_changed;
  END IF;

  -- Direct browser-to-Supabase mutations cannot provide Next/X-Forwarded-For.
  -- Keep the database trigger's metadata honest instead of storing a database
  -- proxy address (commonly ::1) as the user's IP.
  v_peer := NULL;

  INSERT INTO audit_activity_logs (
    account_id, user_id, user_name, ip_address, module, record_id,
    sales_order, operation, payload
  ) VALUES (
    v_account_id, v_user_id, v_user_name, v_peer, v_module, v_record_id,
    v_sales_order, v_operation, v_payload
  );

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS audit_contacts_changes ON contacts;
CREATE TRIGGER audit_contacts_changes
  AFTER INSERT OR UPDATE OR DELETE ON contacts
  FOR EACH ROW EXECUTE FUNCTION audit_record_change();

DROP TRIGGER IF EXISTS audit_deals_changes ON deals;
CREATE TRIGGER audit_deals_changes
  AFTER INSERT OR UPDATE OR DELETE ON deals
  FOR EACH ROW EXECUTE FUNCTION audit_record_change();
