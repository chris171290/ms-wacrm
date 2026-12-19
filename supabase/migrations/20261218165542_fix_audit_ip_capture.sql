-- Follow-up migration: direct Supabase/Postgres mutations do not expose
-- the browser IP. Do not store inet_client_addr() (usually ::1) as
-- though it were the user's address. Real client IPs are supplied by
-- /api/audit-events and /api/deals/[id]/mark-won from X-Forwarded-For.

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

    -- Integration is recorded explicitly by the Next.js server endpoint,
    -- with the real forwarded client IP and opportunity payload.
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
       AND OLD.esta_integrado IS DISTINCT FROM NEW.esta_integrado
       AND NEW.esta_integrado = FALSE THEN
      v_operation := 'Desbloquear';
    ELSE
      v_operation := 'Actualizar';
    END IF;
    v_payload := v_changed;
  END IF;

  INSERT INTO audit_activity_logs (
    account_id, user_id, user_name, ip_address, module, record_id,
    sales_order, operation, payload
  ) VALUES (
    v_account_id, v_user_id, v_user_name, NULL, v_module, v_record_id,
    v_sales_order, v_operation, v_payload
  );

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
