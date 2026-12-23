BEGIN;
CREATE EXTENSION IF NOT EXISTS vector;
CREATE SCHEMA iclare;
SET LOCAL search_path=iclare,public;
CREATE ROLE iclare_runtime NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE FUNCTION tenant() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.tenant',true),'')::uuid $$;
CREATE FUNCTION principal() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.principal',true),'')::uuid $$;
-- Each user owns a partition of a tenant. Collaboration needs a separate policy.
CREATE TABLE accounts(
 tenant_id uuid NOT NULL, owner_id uuid NOT NULL, id uuid NOT NULL,
 provider text NOT NULL, mode text NOT NULL DEFAULT 'provider' CHECK(mode IN ('provider','desktop','cloud')),
 cloud_until timestamptz, semantic_until timestamptz,
 retention_days int NOT NULL DEFAULT 7 CHECK(retention_days BETWEEN 1 AND 365),
 quota_bytes bigint NOT NULL DEFAULT 52428800 CHECK(quota_bytes>=0),
 used_bytes bigint NOT NULL DEFAULT 0 CHECK(used_bytes BETWEEN 0 AND quota_bytes),
 PRIMARY KEY(tenant_id,owner_id,id),
 CHECK(mode='cloud' OR (cloud_until IS NULL AND semantic_until IS NULL)),
 CHECK(mode<>'cloud' OR cloud_until IS NOT NULL)
);
CREATE TABLE credentials(
 tenant_id uuid,owner_id uuid,account_id uuid,key_ref text NOT NULL,
 sealed_token bytea NOT NULL,nonce bytea NOT NULL,
 PRIMARY KEY(tenant_id,owner_id,account_id),
 FOREIGN KEY(tenant_id,owner_id,account_id) REFERENCES accounts ON DELETE CASCADE
);
CREATE TABLE cursors(
 tenant_id uuid,owner_id uuid,account_id uuid,scope text,checkpoint text NOT NULL,
 PRIMARY KEY(tenant_id,owner_id,account_id,scope),
 FOREIGN KEY(tenant_id,owner_id,account_id) REFERENCES accounts ON DELETE CASCADE
);
CREATE TABLE messages(
 tenant_id uuid,owner_id uuid,account_id uuid,external_id text,revision text NOT NULL,
 thread_id text,subject text NOT NULL,sender text NOT NULL,received_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL,
 document tsvector GENERATED ALWAYS AS (to_tsvector('simple',subject||' '||sender)) STORED,
 PRIMARY KEY(tenant_id,owner_id,account_id,external_id),
 FOREIGN KEY(tenant_id,owner_id,account_id) REFERENCES accounts ON DELETE CASCADE
);
CREATE INDEX mail_search ON messages USING gin(document);
CREATE INDEX mail_expiry ON messages(expires_at);
CREATE TABLE embeddings(
 tenant_id uuid,owner_id uuid,account_id uuid,external_id text,model text,
 embedding vector(384) NOT NULL,expires_at timestamptz NOT NULL,
 PRIMARY KEY(tenant_id,owner_id,account_id,external_id,model),
 FOREIGN KEY(tenant_id,owner_id,account_id,external_id) REFERENCES messages ON DELETE CASCADE
);
CREATE TABLE agents(tenant_id uuid,owner_id uuid,id uuid,instructions text NOT NULL,
 PRIMARY KEY(tenant_id,owner_id,id));
CREATE TABLE permissions(
 tenant_id uuid,owner_id uuid,account_id uuid,agent_id uuid,external_id text,tool text,
 valid_until timestamptz NOT NULL,
 PRIMARY KEY(tenant_id,owner_id,account_id,agent_id,external_id,tool),
 FOREIGN KEY(tenant_id,owner_id,agent_id) REFERENCES agents ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,owner_id,account_id) REFERENCES accounts ON DELETE CASCADE
);
CREATE TABLE automations(tenant_id uuid,owner_id uuid,id uuid,agent_id uuid NOT NULL,
 enabled boolean NOT NULL DEFAULT false,rule jsonb NOT NULL,
 PRIMARY KEY(tenant_id,owner_id,id),FOREIGN KEY(tenant_id,owner_id,agent_id) REFERENCES agents ON DELETE CASCADE);
CREATE TABLE comments(tenant_id uuid,owner_id uuid,id uuid,account_id uuid NOT NULL,
 external_id text NOT NULL,note text NOT NULL,PRIMARY KEY(tenant_id,owner_id,id));
CREATE TABLE audit(tenant_id uuid,owner_id uuid,id uuid,occurred_at timestamptz DEFAULT now(),
 operation text NOT NULL,request_id uuid NOT NULL,outcome text NOT NULL,
 PRIMARY KEY(tenant_id,owner_id,id),UNIQUE(tenant_id,owner_id,request_id));
DO $$
DECLARE rel text;
BEGIN
 FOREACH rel IN ARRAY ARRAY['accounts','credentials','cursors','messages','embeddings','agents','permissions','automations','comments','audit'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',rel);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',rel);
 EXECUTE format('CREATE POLICY partition_owner ON %I USING (tenant_id=iclare.tenant() AND owner_id=iclare.principal()) WITH CHECK (tenant_id=iclare.tenant() AND owner_id=iclare.principal())',rel);
 END LOOP;
END $$;
CREATE POLICY unexpired ON messages AS RESTRICTIVE USING (expires_at>now());
CREATE POLICY authorized ON embeddings AS RESTRICTIVE USING (
 expires_at>now() AND EXISTS(SELECT FROM accounts a WHERE a.id=embeddings.account_id AND a.mode='cloud' AND least(a.cloud_until,a.semantic_until)>now() AND a.semantic_until IS NOT NULL)
 AND EXISTS(SELECT FROM messages m WHERE m.account_id=embeddings.account_id AND m.external_id=embeddings.external_id)
);
GRANT USAGE ON SCHEMA iclare TO iclare_runtime;
GRANT SELECT ON accounts,agents,permissions,automations,audit,cursors,messages,embeddings TO iclare_runtime;
GRANT SELECT,INSERT,UPDATE,DELETE ON comments TO iclare_runtime;
-- Trusted broker writes grants and cache. Runtime never receives token access.
COMMIT;
