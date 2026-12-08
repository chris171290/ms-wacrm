CREATE INDEX IF NOT EXISTS idx_deals_integrated_contact
  ON deals(contact_id)
  WHERE esta_integrado = true;

CREATE OR REPLACE FUNCTION contact_has_integrated_deal(target_contact_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.contacts c
    JOIN public.deals d ON d.contact_id = c.id
    WHERE c.id = target_contact_id
      AND d.esta_integrado = true
      AND public.is_account_member(c.account_id)
  );
$$;

ALTER FUNCTION contact_has_integrated_deal(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION contact_has_integrated_deal(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION contact_has_integrated_deal(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION get_integrated_contact_ids(p_contact_ids UUID[])
RETURNS TABLE(contact_id UUID)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT c.id
  FROM public.contacts c
  WHERE c.id = ANY(COALESCE(p_contact_ids, ARRAY[]::UUID[]))
    AND public.is_account_member(c.account_id)
    AND public.contact_has_integrated_deal(c.id);
$$;

ALTER FUNCTION get_integrated_contact_ids(UUID[]) OWNER TO postgres;
REVOKE ALL ON FUNCTION get_integrated_contact_ids(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_integrated_contact_ids(UUID[]) TO authenticated, service_role;

DROP POLICY IF EXISTS contacts_update ON contacts;
CREATE POLICY contacts_update ON contacts FOR UPDATE USING (
  is_account_member(account_id, 'agent')
  AND NOT contact_has_integrated_deal(id)
) WITH CHECK (
  is_account_member(account_id, 'agent')
  AND NOT contact_has_integrated_deal(id)
);

DROP POLICY IF EXISTS contacts_delete ON contacts;
CREATE POLICY contacts_delete ON contacts FOR DELETE USING (
  is_account_member(account_id, 'agent')
  AND NOT contact_has_integrated_deal(id)
);

DROP POLICY IF EXISTS contact_notes_insert ON contact_notes;
CREATE POLICY contact_notes_insert ON contact_notes FOR INSERT WITH CHECK (
  is_account_member(account_id, 'agent')
  AND NOT contact_has_integrated_deal(contact_id)
);

DROP POLICY IF EXISTS contact_notes_update ON contact_notes;
CREATE POLICY contact_notes_update ON contact_notes FOR UPDATE USING (
  is_account_member(account_id, 'agent')
  AND NOT contact_has_integrated_deal(contact_id)
) WITH CHECK (
  is_account_member(account_id, 'agent')
  AND NOT contact_has_integrated_deal(contact_id)
);

DROP POLICY IF EXISTS contact_notes_delete ON contact_notes;
CREATE POLICY contact_notes_delete ON contact_notes FOR DELETE USING (
  is_account_member(account_id, 'agent')
  AND NOT contact_has_integrated_deal(contact_id)
);

DROP POLICY IF EXISTS contact_tags_modify ON contact_tags;
CREATE POLICY contact_tags_modify ON contact_tags FOR ALL USING (
  EXISTS (
    SELECT 1
    FROM contacts c
    WHERE c.id = contact_tags.contact_id
      AND is_account_member(c.account_id, 'agent')
      AND NOT contact_has_integrated_deal(c.id)
  )
) WITH CHECK (
  EXISTS (
    SELECT 1
    FROM contacts c
    WHERE c.id = contact_tags.contact_id
      AND is_account_member(c.account_id, 'agent')
      AND NOT contact_has_integrated_deal(c.id)
  )
);

DROP POLICY IF EXISTS contact_custom_values_modify ON contact_custom_values;
CREATE POLICY contact_custom_values_modify ON contact_custom_values FOR ALL USING (
  EXISTS (
    SELECT 1
    FROM contacts c
    WHERE c.id = contact_custom_values.contact_id
      AND is_account_member(c.account_id, 'agent')
      AND NOT contact_has_integrated_deal(c.id)
  )
) WITH CHECK (
  EXISTS (
    SELECT 1
    FROM contacts c
    WHERE c.id = contact_custom_values.contact_id
      AND is_account_member(c.account_id, 'agent')
      AND NOT contact_has_integrated_deal(c.id)
  )
);
