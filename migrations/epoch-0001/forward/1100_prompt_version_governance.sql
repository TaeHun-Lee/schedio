CREATE TABLE automation_erasure_authorizations (
  id TEXT PRIMARY KEY NOT NULL,
  automation_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  automation_revision INTEGER NOT NULL,
  confirmation_name_digest TEXT NOT NULL,
  state TEXT NOT NULL,
  approved_by_id TEXT NOT NULL,
  approved_at TEXT NOT NULL,
  consumed_by_id TEXT,
  consumed_at TEXT,
  CONSTRAINT automation_erasure_authorizations_revision_check
    CHECK (automation_revision >= 1),
  CONSTRAINT automation_erasure_authorizations_digest_check
    CHECK (
      length(confirmation_name_digest) = 71
      AND substr(confirmation_name_digest, 1, 7) = 'sha256:'
      AND substr(confirmation_name_digest, 8) NOT GLOB '*[^0-9a-f]*'
    ),
  CONSTRAINT automation_erasure_authorizations_state_check
    CHECK (
      (state = 'approved' AND consumed_by_id IS NULL AND consumed_at IS NULL)
      OR
      (state = 'consumed' AND consumed_by_id IS NOT NULL AND consumed_at IS NOT NULL)
    )
);

CREATE UNIQUE INDEX automation_erasure_authorizations_automation_revision_idx
ON automation_erasure_authorizations (automation_id, automation_revision);

CREATE INDEX automation_erasure_authorizations_lookup_idx
ON automation_erasure_authorizations (
  automation_id,
  state,
  owner_id,
  workspace_id,
  automation_revision
);

CREATE TRIGGER prompt_versions_no_update
BEFORE UPDATE ON prompt_versions
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'prompt versions are immutable');
END;

CREATE TRIGGER prompt_versions_delete_requires_erasure_authorization
BEFORE DELETE ON prompt_versions
FOR EACH ROW
WHEN NOT EXISTS (
  SELECT 1
  FROM automation_erasure_authorizations AS authorization
  INNER JOIN automations AS automation
    ON automation.id = OLD.automation_id
   AND automation.owner_id = authorization.owner_id
   AND automation.workspace_id = authorization.workspace_id
   AND automation.revision = authorization.automation_revision
  WHERE authorization.automation_id = OLD.automation_id
    AND authorization.state = 'approved'
    AND authorization.consumed_by_id IS NULL
    AND authorization.consumed_at IS NULL
)
BEGIN
  SELECT RAISE(ABORT, 'prompt version deletion requires exact approved erasure authorization');
END;

CREATE TRIGGER automation_erasure_authorizations_state_transition_only
BEFORE UPDATE ON automation_erasure_authorizations
FOR EACH ROW
WHEN NOT (
  OLD.state = 'approved'
  AND NEW.state = 'consumed'
  AND OLD.id IS NEW.id
  AND OLD.automation_id IS NEW.automation_id
  AND OLD.owner_id IS NEW.owner_id
  AND OLD.workspace_id IS NEW.workspace_id
  AND OLD.automation_revision IS NEW.automation_revision
  AND OLD.confirmation_name_digest IS NEW.confirmation_name_digest
  AND OLD.approved_by_id IS NEW.approved_by_id
  AND OLD.approved_at IS NEW.approved_at
  AND OLD.consumed_by_id IS NULL
  AND OLD.consumed_at IS NULL
  AND NEW.consumed_by_id IS NOT NULL
  AND NEW.consumed_at IS NOT NULL
)
BEGIN
  SELECT RAISE(ABORT, 'erasure authorization only permits approved to consumed transition');
END;

CREATE TRIGGER automation_erasure_authorizations_no_delete
BEFORE DELETE ON automation_erasure_authorizations
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'erasure authorizations are append-only');
END;
