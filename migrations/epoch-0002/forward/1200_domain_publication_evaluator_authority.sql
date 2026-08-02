-- Forward-only epoch-0002 closure for server-owned Pack publication evaluator authority.
-- Historical DomainDefinitionVersion rows remain NULL and are read as legacy_unverified.

ALTER TABLE `domain_definition_versions`
ADD `publication_evaluator_authority_json` text;

--> statement-breakpoint

CREATE TRIGGER `domain_definition_publication_evaluator_authority_immutable`
BEFORE UPDATE OF `publication_evaluator_authority_json` ON `domain_definition_versions`
WHEN NOT (NEW.`publication_evaluator_authority_json` IS OLD.`publication_evaluator_authority_json`)
BEGIN
  SELECT RAISE(ABORT, 'DOMAIN_PUBLICATION_EVALUATOR_AUTHORITY_IMMUTABLE');
END;

--> statement-breakpoint

CREATE TRIGGER `domain_definition_publication_evaluator_authority_insert_guard`
BEFORE INSERT ON `domain_definition_versions`
WHEN CASE
  WHEN NEW.`publication_evaluator_authority_json` IS NULL
    OR typeof(NEW.`publication_evaluator_authority_json`) <> 'text'
    OR instr(CAST(NEW.`publication_evaluator_authority_json` AS BLOB), x'00') > 0
    OR json_valid(NEW.`publication_evaluator_authority_json`) = 0
    OR json_type(NEW.`publication_evaluator_authority_json`, '$') IS NOT 'object'
  THEN 1
  ELSE
    json_extract(NEW.`publication_evaluator_authority_json`, '$.contractVersion')
      <> 'schedio-domain-publication-evaluator-authority-v1'
    OR json_type(NEW.`publication_evaluator_authority_json`, '$.packRef') IS NOT 'object'
    OR json_type(NEW.`publication_evaluator_authority_json`, '$.packEvaluatorRef') NOT IN ('object', 'null')
    OR EXISTS (
      SELECT 1 FROM json_each(NEW.`publication_evaluator_authority_json`)
      WHERE key NOT IN ('contractVersion', 'packRef', 'packEvaluatorRef')
    )
    OR json_extract(NEW.`publication_evaluator_authority_json`, '$.packRef') <> json_object(
      'id', NEW.`pack_id`,
      'version', NEW.`pack_version`,
      'contractVersion', NEW.`pack_contract_version`,
      'implementationDigest', NEW.`pack_implementation_digest`
    )
    OR EXISTS (
      SELECT 1 FROM json_each(NEW.`publication_evaluator_authority_json`, '$.packRef')
      WHERE key NOT IN ('id', 'version', 'contractVersion', 'implementationDigest')
    )
    OR (
      json_type(NEW.`publication_evaluator_authority_json`, '$.packEvaluatorRef') = 'object'
      AND (
        json_extract(NEW.`publication_evaluator_authority_json`, '$.packEvaluatorRef') <> json_object(
          'id', json_extract(NEW.`publication_evaluator_authority_json`, '$.packEvaluatorRef.id'),
          'version', json_extract(NEW.`publication_evaluator_authority_json`, '$.packEvaluatorRef.version'),
          'implementationDigest', json_extract(NEW.`publication_evaluator_authority_json`, '$.packEvaluatorRef.implementationDigest'),
          'packRef', json(json_extract(NEW.`publication_evaluator_authority_json`, '$.packEvaluatorRef.packRef'))
        )
        OR json_type(NEW.`publication_evaluator_authority_json`, '$.packEvaluatorRef.id') IS NOT 'text'
        OR json_extract(NEW.`publication_evaluator_authority_json`, '$.packEvaluatorRef.id') = ''
        OR json_type(NEW.`publication_evaluator_authority_json`, '$.packEvaluatorRef.version') IS NOT 'text'
        OR json_extract(NEW.`publication_evaluator_authority_json`, '$.packEvaluatorRef.version') = ''
        OR json_type(NEW.`publication_evaluator_authority_json`, '$.packEvaluatorRef.implementationDigest') IS NOT 'text'
        OR json_extract(NEW.`publication_evaluator_authority_json`, '$.packEvaluatorRef.implementationDigest') = ''
        OR json_extract(NEW.`publication_evaluator_authority_json`, '$.packEvaluatorRef.packRef')
          <> json_extract(NEW.`publication_evaluator_authority_json`, '$.packRef')
        OR EXISTS (
          SELECT 1 FROM json_each(NEW.`publication_evaluator_authority_json`, '$.packEvaluatorRef')
          WHERE key NOT IN ('id', 'version', 'implementationDigest', 'packRef')
        )
      )
    )
    OR NEW.`publication_evaluator_authority_json` <> json_object(
      'contractVersion', 'schedio-domain-publication-evaluator-authority-v1',
      'packRef', json(json_extract(NEW.`publication_evaluator_authority_json`, '$.packRef')),
      'packEvaluatorRef', CASE
        WHEN json_type(NEW.`publication_evaluator_authority_json`, '$.packEvaluatorRef') = 'null' THEN NULL
        ELSE json(json_extract(NEW.`publication_evaluator_authority_json`, '$.packEvaluatorRef'))
      END
    )
END
BEGIN
  SELECT RAISE(ABORT, 'DOMAIN_PUBLICATION_EVALUATOR_AUTHORITY_INVALID');
END;

--> statement-breakpoint

CREATE TRIGGER `run_intent_publication_evaluator_authority_insert_guard`
BEFORE INSERT ON `run_intents`
WHEN (
  NEW.`publication_policy_ref_json` IS NOT NULL
  OR NEW.`publication_pipeline_ref_json` IS NOT NULL
) AND CASE
  WHEN NEW.`publication_pipeline_ref_json` IS NULL
    OR typeof(NEW.`publication_pipeline_ref_json`) <> 'text'
    OR json_valid(NEW.`publication_pipeline_ref_json`) = 0
  THEN 1
  ELSE NOT EXISTS (
    SELECT 1
    FROM `domain_definition_versions` AS d
    WHERE d.`id` = NEW.`domain_definition_version_id`
      AND d.`automation_id` = NEW.`automation_id`
      AND d.`version` = NEW.`domain_definition_version`
      AND d.`publication_evaluator_authority_json` IS NOT NULL
      AND json_valid(d.`publication_evaluator_authority_json`) = 1
      AND json_type(d.`publication_evaluator_authority_json`, '$') = 'object'
      AND json_extract(d.`publication_evaluator_authority_json`, '$.packRef') = NEW.`pack_ref_json`
      AND json_extract(d.`publication_evaluator_authority_json`, '$.packRef')
        = json_extract(NEW.`publication_pipeline_ref_json`, '$.packRef')
      AND json_type(d.`publication_evaluator_authority_json`, '$.packEvaluatorRef')
        = json_type(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef')
      AND (
        json_type(d.`publication_evaluator_authority_json`, '$.packEvaluatorRef') = 'null'
        OR json_extract(d.`publication_evaluator_authority_json`, '$.packEvaluatorRef')
          = json_extract(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef')
      )
  )
END
BEGIN
  SELECT RAISE(ABORT, 'PUBLICATION_EVALUATOR_AUTHORITY_MISMATCH');
END;
