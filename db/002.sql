BEGIN;
SET LOCAL search_path=iclare,public;

-- Trusted services check this predicate before every individual cloud read.
-- The agent never has a database role or direct access to this function.
CREATE FUNCTION may_read(agent uuid, account uuid, message text, operation text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=iclare,pg_catalog AS $$
 SELECT EXISTS (
 SELECT FROM permissions p
 JOIN accounts a ON (a.tenant_id,a.owner_id,a.id)=(p.tenant_id,p.owner_id,p.account_id)
 JOIN messages m ON (m.tenant_id,m.owner_id,m.account_id,m.external_id)=(p.tenant_id,p.owner_id,p.account_id,p.external_id)
 WHERE p.tenant_id=tenant() AND p.owner_id=principal()
 AND p.agent_id=agent AND p.account_id=account AND p.external_id=message
 AND p.tool=operation AND operation IN ('get_email','summarize_email')
 AND p.valid_until>statement_timestamp() AND a.mode='cloud'
 AND a.cloud_until>statement_timestamp() AND m.expires_at>statement_timestamp()
 );
$$;
REVOKE ALL ON FUNCTION may_read FROM PUBLIC;
GRANT EXECUTE ON FUNCTION may_read TO iclare_runtime;

CREATE FUNCTION purge_vectors() RETURNS trigger LANGUAGE plpgsql SET search_path=iclare,pg_catalog AS $$
BEGIN
 DELETE FROM embeddings WHERE tenant_id=NEW.tenant_id AND owner_id=NEW.owner_id AND account_id=NEW.id;
 RETURN NEW;
END $$;
CREATE TRIGGER revoke_index AFTER UPDATE OF semantic_until,cloud_until,mode ON accounts
 FOR EACH ROW WHEN (NEW.semantic_until IS DISTINCT FROM OLD.semantic_until OR NEW.cloud_until IS DISTINCT FROM OLD.cloud_until OR NEW.mode IS DISTINCT FROM OLD.mode)
 EXECUTE FUNCTION purge_vectors();
COMMIT;
