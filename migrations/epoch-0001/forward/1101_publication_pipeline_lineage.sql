ALTER TABLE `run_intents` ADD `publication_pipeline_ref_json` text;--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `publication_pipeline_ref_json` text;--> statement-breakpoint
ALTER TABLE `execution_checkpoints` ADD `publication_pipeline_ref_json` text;--> statement-breakpoint
ALTER TABLE `evidence_snapshots` ADD `publication_policy_ref_json` text;--> statement-breakpoint
ALTER TABLE `evidence_snapshots` ADD `publication_pipeline_ref_json` text;--> statement-breakpoint

CREATE TRIGGER `run_intent_publication_pipeline_ref_immutable`
BEFORE UPDATE OF `publication_pipeline_ref_json` ON `run_intents`
WHEN NOT (NEW.`publication_pipeline_ref_json` IS OLD.`publication_pipeline_ref_json`)
BEGIN
  SELECT RAISE(ABORT, 'PUBLICATION_PIPELINE_REF_IMMUTABLE');
END;--> statement-breakpoint

CREATE TRIGGER `execution_run_publication_pipeline_ref_immutable`
BEFORE UPDATE OF `publication_pipeline_ref_json` ON `execution_runs`
WHEN NOT (NEW.`publication_pipeline_ref_json` IS OLD.`publication_pipeline_ref_json`)
BEGIN
  SELECT RAISE(ABORT, 'PUBLICATION_PIPELINE_REF_IMMUTABLE');
END;--> statement-breakpoint

CREATE TRIGGER `execution_checkpoint_publication_pipeline_ref_immutable`
BEFORE UPDATE OF `publication_pipeline_ref_json` ON `execution_checkpoints`
WHEN NOT (NEW.`publication_pipeline_ref_json` IS OLD.`publication_pipeline_ref_json`)
BEGIN
  SELECT RAISE(ABORT, 'PUBLICATION_PIPELINE_REF_IMMUTABLE');
END;--> statement-breakpoint

CREATE TRIGGER `run_intent_publication_pipeline_insert_guard`
BEFORE INSERT ON `run_intents`
WHEN NEW.`result_validator_version` LIKE 'schedio-publication-pipeline-v2:%'
BEGIN
  SELECT CASE WHEN
    NEW.`publication_policy_ref_json` IS NULL
    OR NEW.`publication_pipeline_ref_json` IS NULL
    OR NEW.`pack_ref_json` IS NULL
    OR NEW.`domain_definition_version_id` IS NULL
    OR NEW.`domain_definition_version` IS NULL
    OR typeof(NEW.`publication_policy_ref_json`) <> 'text'
    OR typeof(NEW.`publication_pipeline_ref_json`) <> 'text'
    OR typeof(NEW.`pack_ref_json`) <> 'text'
    OR json_valid(NEW.`publication_policy_ref_json`) = 0
    OR json_valid(NEW.`publication_pipeline_ref_json`) = 0
    OR json_valid(NEW.`pack_ref_json`) = 0
    OR json_type(NEW.`publication_policy_ref_json`, '$') IS NOT 'object'
    OR json_type(NEW.`publication_pipeline_ref_json`, '$') IS NOT 'object'
    OR json_type(NEW.`pack_ref_json`, '$') IS NOT 'object'
    OR instr(CAST(NEW.`publication_policy_ref_json` AS BLOB), x'00') > 0
    OR instr(CAST(NEW.`publication_pipeline_ref_json` AS BLOB), x'00') > 0
    OR instr(CAST(NEW.`pack_ref_json` AS BLOB), x'00') > 0
  THEN RAISE(ABORT, 'PUBLICATION_PIPELINE_REF_INVALID') END;

  SELECT CASE WHEN
    json_extract(NEW.`publication_pipeline_ref_json`, '$.contractVersion')
      <> 'schedio-publication-pipeline-ref-v1'
    OR json_type(NEW.`publication_pipeline_ref_json`, '$.identity') IS NOT 'text'
    OR json_extract(NEW.`publication_pipeline_ref_json`, '$.identity')
      <> NEW.`result_validator_version`
    OR json_type(NEW.`publication_pipeline_ref_json`, '$.genericEvaluatorRef') IS NOT 'object'
    OR json_type(NEW.`publication_pipeline_ref_json`, '$.declarativePolicyRef') IS NOT 'object'
    OR json_type(NEW.`publication_pipeline_ref_json`, '$.packRef') IS NOT 'object'
    OR json_type(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef') NOT IN ('object', 'null')
    OR EXISTS (
      SELECT 1 FROM json_each(NEW.`publication_pipeline_ref_json`)
      WHERE key NOT IN (
        'contractVersion', 'identity', 'genericEvaluatorRef',
        'declarativePolicyRef', 'packRef', 'packEvaluatorRef'
      )
    )
  THEN RAISE(ABORT, 'PUBLICATION_PIPELINE_REF_SHAPE_INVALID') END;

  SELECT CASE WHEN
    json_extract(NEW.`publication_pipeline_ref_json`, '$.genericEvaluatorRef')
      <> '{"id":"generic-publication-quality","version":"1.0.0","implementationDigest":"sha256:1429f60cf780d431714061bc8720cb4a5c702d513b7eafd8f1ffd021e0f36b00"}'
    OR EXISTS (
      SELECT 1 FROM json_each(NEW.`publication_pipeline_ref_json`, '$.genericEvaluatorRef')
      WHERE key NOT IN ('id', 'version', 'implementationDigest')
    )
  THEN RAISE(ABORT, 'PUBLICATION_PIPELINE_GENERIC_EVALUATOR_INVALID') END;

  SELECT CASE WHEN
    NEW.`publication_policy_ref_json` <> json_object(
      'domainDefinitionVersionId', json_extract(NEW.`publication_policy_ref_json`, '$.domainDefinitionVersionId'),
      'domainDefinitionVersion', json_extract(NEW.`publication_policy_ref_json`, '$.domainDefinitionVersion'),
      'contractVersion', json_extract(NEW.`publication_policy_ref_json`, '$.contractVersion'),
      'policyVersion', json_extract(NEW.`publication_policy_ref_json`, '$.policyVersion'),
      'policyDigest', json_extract(NEW.`publication_policy_ref_json`, '$.policyDigest'),
      'evaluatorVersion', json_extract(NEW.`publication_policy_ref_json`, '$.evaluatorVersion')
    )
    OR EXISTS (
      SELECT 1 FROM json_each(NEW.`publication_policy_ref_json`)
      WHERE key NOT IN (
        'domainDefinitionVersionId', 'domainDefinitionVersion', 'contractVersion',
        'policyVersion', 'policyDigest', 'evaluatorVersion'
      )
    )
    OR json_extract(NEW.`publication_pipeline_ref_json`, '$.declarativePolicyRef')
      <> NEW.`publication_policy_ref_json`
  THEN RAISE(ABORT, 'PUBLICATION_PIPELINE_POLICY_REF_INVALID') END;

  SELECT CASE WHEN
    NEW.`pack_ref_json` <> json_object(
      'id', json_extract(NEW.`pack_ref_json`, '$.id'),
      'version', json_extract(NEW.`pack_ref_json`, '$.version'),
      'contractVersion', json_extract(NEW.`pack_ref_json`, '$.contractVersion'),
      'implementationDigest', json_extract(NEW.`pack_ref_json`, '$.implementationDigest')
    )
    OR EXISTS (
      SELECT 1 FROM json_each(NEW.`pack_ref_json`)
      WHERE key NOT IN ('id', 'version', 'contractVersion', 'implementationDigest')
    )
    OR json_extract(NEW.`publication_pipeline_ref_json`, '$.packRef') <> NEW.`pack_ref_json`
  THEN RAISE(ABORT, 'PUBLICATION_PIPELINE_PACK_REF_INVALID') END;

  SELECT CASE WHEN
    json_type(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef') = 'object'
    AND (
      json_extract(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef') <> json_object(
        'id', json_extract(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef.id'),
        'version', json_extract(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef.version'),
        'implementationDigest', json_extract(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef.implementationDigest'),
        'packRef', json(json_extract(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef.packRef'))
      )
      OR json_type(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef.id') IS NOT 'text'
      OR json_type(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef.version') IS NOT 'text'
      OR json_type(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef.implementationDigest') IS NOT 'text'
      OR json_extract(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef.packRef')
        <> NEW.`pack_ref_json`
      OR EXISTS (
        SELECT 1 FROM json_each(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef')
        WHERE key NOT IN ('id', 'version', 'implementationDigest', 'packRef')
      )
    )
  THEN RAISE(ABORT, 'PUBLICATION_PIPELINE_PACK_EVALUATOR_INVALID') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM `domain_definition_versions` AS d
    WHERE d.`id` = NEW.`domain_definition_version_id`
      AND d.`automation_id` = NEW.`automation_id`
      AND d.`version` = NEW.`domain_definition_version`
      AND d.`pack_id` = json_extract(NEW.`pack_ref_json`, '$.id')
      AND d.`pack_version` = json_extract(NEW.`pack_ref_json`, '$.version')
      AND d.`pack_contract_version` = json_extract(NEW.`pack_ref_json`, '$.contractVersion')
      AND d.`pack_implementation_digest` = json_extract(NEW.`pack_ref_json`, '$.implementationDigest')
      AND d.`id` = json_extract(NEW.`publication_policy_ref_json`, '$.domainDefinitionVersionId')
      AND d.`version` = json_extract(NEW.`publication_policy_ref_json`, '$.domainDefinitionVersion')
      AND json_extract(d.`declarative_publication_policy_json`, '$.contractVersion')
        = json_extract(NEW.`publication_policy_ref_json`, '$.contractVersion')
      AND json_extract(d.`declarative_publication_policy_json`, '$.policyVersion')
        = json_extract(NEW.`publication_policy_ref_json`, '$.policyVersion')
      AND d.`declarative_publication_policy_digest`
        = json_extract(NEW.`publication_policy_ref_json`, '$.policyDigest')
      AND d.`declarative_publication_evaluator_version`
        = json_extract(NEW.`publication_policy_ref_json`, '$.evaluatorVersion')
  ) THEN RAISE(ABORT, 'PUBLICATION_PIPELINE_DOMAIN_BINDING_INVALID') END;

  SELECT CASE WHEN (
    json_type(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef') = 'null'
    AND NEW.`result_validator_version` <> 'schedio-publication-pipeline-v2:' || json_object(
      'genericEvaluatorRef', json(json_extract(NEW.`publication_pipeline_ref_json`, '$.genericEvaluatorRef')),
      'declarativePolicyRef', json(NEW.`publication_policy_ref_json`),
      'packRef', json(NEW.`pack_ref_json`),
      'packEvaluatorRef', NULL
    )
  ) OR (
    json_type(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef') = 'object'
    AND NEW.`result_validator_version` <> 'schedio-publication-pipeline-v2:' || json_object(
      'genericEvaluatorRef', json(json_extract(NEW.`publication_pipeline_ref_json`, '$.genericEvaluatorRef')),
      'declarativePolicyRef', json(NEW.`publication_policy_ref_json`),
      'packRef', json(NEW.`pack_ref_json`),
      'packEvaluatorRef', json(json_extract(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef'))
    )
  ) THEN RAISE(ABORT, 'PUBLICATION_PIPELINE_IDENTITY_INVALID') END;

  SELECT CASE WHEN (
    json_type(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef') = 'null'
    AND NEW.`publication_pipeline_ref_json` <> json_object(
      'contractVersion', 'schedio-publication-pipeline-ref-v1',
      'identity', NEW.`result_validator_version`,
      'genericEvaluatorRef', json(json_extract(NEW.`publication_pipeline_ref_json`, '$.genericEvaluatorRef')),
      'declarativePolicyRef', json(NEW.`publication_policy_ref_json`),
      'packRef', json(NEW.`pack_ref_json`),
      'packEvaluatorRef', NULL
    )
  ) OR (
    json_type(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef') = 'object'
    AND NEW.`publication_pipeline_ref_json` <> json_object(
      'contractVersion', 'schedio-publication-pipeline-ref-v1',
      'identity', NEW.`result_validator_version`,
      'genericEvaluatorRef', json(json_extract(NEW.`publication_pipeline_ref_json`, '$.genericEvaluatorRef')),
      'declarativePolicyRef', json(NEW.`publication_policy_ref_json`),
      'packRef', json(NEW.`pack_ref_json`),
      'packEvaluatorRef', json(json_extract(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef'))
    )
  ) THEN RAISE(ABORT, 'PUBLICATION_PIPELINE_TEXT_INVALID') END;
END;--> statement-breakpoint

CREATE TRIGGER `execution_run_publication_pipeline_insert_guard`
BEFORE INSERT ON `execution_runs`
WHEN NEW.`publication_policy_ref_json` IS NOT NULL
  OR NEW.`publication_pipeline_ref_json` IS NOT NULL
  OR EXISTS (
    SELECT 1 FROM `run_intents` AS i
    WHERE i.`id` = NEW.`run_intent_id`
      AND i.`result_validator_version` LIKE 'schedio-publication-pipeline-v2:%'
  )
BEGIN
  SELECT CASE WHEN
    NEW.`publication_policy_ref_json` IS NULL
    OR NEW.`publication_pipeline_ref_json` IS NULL
    OR typeof(NEW.`publication_policy_ref_json`) <> 'text'
    OR typeof(NEW.`publication_pipeline_ref_json`) <> 'text'
    OR json_valid(NEW.`publication_policy_ref_json`) = 0
    OR json_valid(NEW.`publication_pipeline_ref_json`) = 0
    OR json_type(NEW.`publication_pipeline_ref_json`, '$') IS NOT 'object'
    OR json_extract(NEW.`publication_pipeline_ref_json`, '$.contractVersion')
      <> 'schedio-publication-pipeline-ref-v1'
    OR json_type(NEW.`publication_pipeline_ref_json`, '$.identity') IS NOT 'text'
    OR json_extract(NEW.`publication_pipeline_ref_json`, '$.identity')
      NOT LIKE 'schedio-publication-pipeline-v2:%'
    OR json_extract(NEW.`publication_pipeline_ref_json`, '$.declarativePolicyRef')
      <> NEW.`publication_policy_ref_json`
    OR json_extract(NEW.`publication_pipeline_ref_json`, '$.packRef') <> json_object(
      'id', NEW.`pack_id`,
      'version', NEW.`pack_version`,
      'contractVersion', NEW.`pack_contract_version`,
      'implementationDigest', NEW.`pack_implementation_digest`
    )
  THEN RAISE(ABORT, 'PUBLICATION_PIPELINE_RUN_INVALID') END;

  SELECT CASE WHEN
    EXISTS (
      SELECT 1 FROM json_each(NEW.`publication_pipeline_ref_json`)
      WHERE key NOT IN (
        'contractVersion', 'identity', 'genericEvaluatorRef',
        'declarativePolicyRef', 'packRef', 'packEvaluatorRef'
      )
    )
    OR json_extract(NEW.`publication_pipeline_ref_json`, '$.genericEvaluatorRef')
      <> '{"id":"generic-publication-quality","version":"1.0.0","implementationDigest":"sha256:1429f60cf780d431714061bc8720cb4a5c702d513b7eafd8f1ffd021e0f36b00"}'
    OR NEW.`publication_policy_ref_json` <> json_object(
      'domainDefinitionVersionId', json_extract(NEW.`publication_policy_ref_json`, '$.domainDefinitionVersionId'),
      'domainDefinitionVersion', json_extract(NEW.`publication_policy_ref_json`, '$.domainDefinitionVersion'),
      'contractVersion', json_extract(NEW.`publication_policy_ref_json`, '$.contractVersion'),
      'policyVersion', json_extract(NEW.`publication_policy_ref_json`, '$.policyVersion'),
      'policyDigest', json_extract(NEW.`publication_policy_ref_json`, '$.policyDigest'),
      'evaluatorVersion', json_extract(NEW.`publication_policy_ref_json`, '$.evaluatorVersion')
    )
    OR json_type(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef') NOT IN ('object', 'null')
    OR (
      json_type(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef') = 'object'
      AND (
        json_extract(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef') <> json_object(
          'id', json_extract(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef.id'),
          'version', json_extract(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef.version'),
          'implementationDigest', json_extract(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef.implementationDigest'),
          'packRef', json(json_extract(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef.packRef'))
        )
        OR json_extract(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef.packRef')
          <> json_extract(NEW.`publication_pipeline_ref_json`, '$.packRef')
      )
    )
  THEN RAISE(ABORT, 'PUBLICATION_PIPELINE_RUN_SHAPE_INVALID') END;

  SELECT CASE WHEN (
    json_type(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef') = 'null'
    AND json_extract(NEW.`publication_pipeline_ref_json`, '$.identity')
      <> 'schedio-publication-pipeline-v2:' || json_object(
        'genericEvaluatorRef', json(json_extract(NEW.`publication_pipeline_ref_json`, '$.genericEvaluatorRef')),
        'declarativePolicyRef', json(NEW.`publication_policy_ref_json`),
        'packRef', json(json_extract(NEW.`publication_pipeline_ref_json`, '$.packRef')),
        'packEvaluatorRef', NULL
      )
  ) OR (
    json_type(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef') = 'object'
    AND json_extract(NEW.`publication_pipeline_ref_json`, '$.identity')
      <> 'schedio-publication-pipeline-v2:' || json_object(
        'genericEvaluatorRef', json(json_extract(NEW.`publication_pipeline_ref_json`, '$.genericEvaluatorRef')),
        'declarativePolicyRef', json(NEW.`publication_policy_ref_json`),
        'packRef', json(json_extract(NEW.`publication_pipeline_ref_json`, '$.packRef')),
        'packEvaluatorRef', json(json_extract(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef'))
      )
  ) THEN RAISE(ABORT, 'PUBLICATION_PIPELINE_RUN_IDENTITY_INVALID') END;

  SELECT CASE WHEN (
    json_type(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef') = 'null'
    AND NEW.`publication_pipeline_ref_json` <> json_object(
      'contractVersion', 'schedio-publication-pipeline-ref-v1',
      'identity', json_extract(NEW.`publication_pipeline_ref_json`, '$.identity'),
      'genericEvaluatorRef', json(json_extract(NEW.`publication_pipeline_ref_json`, '$.genericEvaluatorRef')),
      'declarativePolicyRef', json(NEW.`publication_policy_ref_json`),
      'packRef', json(json_extract(NEW.`publication_pipeline_ref_json`, '$.packRef')),
      'packEvaluatorRef', NULL
    )
  ) OR (
    json_type(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef') = 'object'
    AND NEW.`publication_pipeline_ref_json` <> json_object(
      'contractVersion', 'schedio-publication-pipeline-ref-v1',
      'identity', json_extract(NEW.`publication_pipeline_ref_json`, '$.identity'),
      'genericEvaluatorRef', json(json_extract(NEW.`publication_pipeline_ref_json`, '$.genericEvaluatorRef')),
      'declarativePolicyRef', json(NEW.`publication_policy_ref_json`),
      'packRef', json(json_extract(NEW.`publication_pipeline_ref_json`, '$.packRef')),
      'packEvaluatorRef', json(json_extract(NEW.`publication_pipeline_ref_json`, '$.packEvaluatorRef'))
    )
  ) THEN RAISE(ABORT, 'PUBLICATION_PIPELINE_RUN_TEXT_INVALID') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM `domain_definition_versions` AS d
    WHERE d.`automation_id` = NEW.`automation_id`
      AND d.`version` = NEW.`domain_definition_version`
      AND d.`id` = json_extract(NEW.`publication_policy_ref_json`, '$.domainDefinitionVersionId')
      AND d.`version` = json_extract(NEW.`publication_policy_ref_json`, '$.domainDefinitionVersion')
      AND d.`pack_id` = NEW.`pack_id`
      AND d.`pack_version` = NEW.`pack_version`
      AND d.`pack_contract_version` = NEW.`pack_contract_version`
      AND d.`pack_implementation_digest` = NEW.`pack_implementation_digest`
      AND json_extract(d.`declarative_publication_policy_json`, '$.contractVersion')
        = json_extract(NEW.`publication_policy_ref_json`, '$.contractVersion')
      AND json_extract(d.`declarative_publication_policy_json`, '$.policyVersion')
        = json_extract(NEW.`publication_policy_ref_json`, '$.policyVersion')
      AND d.`declarative_publication_policy_digest`
        = json_extract(NEW.`publication_policy_ref_json`, '$.policyDigest')
      AND d.`declarative_publication_evaluator_version`
        = json_extract(NEW.`publication_policy_ref_json`, '$.evaluatorVersion')
  ) THEN RAISE(ABORT, 'PUBLICATION_PIPELINE_RUN_DOMAIN_INVALID') END;

  SELECT CASE WHEN NEW.`run_intent_id` IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM `run_intents` AS i
    WHERE i.`id` = NEW.`run_intent_id`
      AND i.`automation_id` = NEW.`automation_id`
      AND i.`publication_policy_ref_json` = NEW.`publication_policy_ref_json`
      AND i.`publication_pipeline_ref_json` = NEW.`publication_pipeline_ref_json`
      AND i.`result_validator_version`
        = json_extract(NEW.`publication_pipeline_ref_json`, '$.identity')
      AND i.`pack_ref_json` = json_extract(NEW.`publication_pipeline_ref_json`, '$.packRef')
  ) THEN RAISE(ABORT, 'PUBLICATION_PIPELINE_RUN_INTENT_MISMATCH') END;
END;--> statement-breakpoint

CREATE TRIGGER `evidence_snapshot_publication_pipeline_insert_guard`
BEFORE INSERT ON `evidence_snapshots`
WHEN EXISTS (
  SELECT 1 FROM `execution_runs` AS r
  WHERE r.`id` = NEW.`run_id`
    AND (r.`publication_policy_ref_json` IS NOT NULL OR r.`publication_pipeline_ref_json` IS NOT NULL)
)
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM `execution_runs` AS r
    WHERE r.`id` = NEW.`run_id`
      AND r.`automation_id` = NEW.`automation_id`
      AND r.`domain_definition_version` = NEW.`domain_definition_version`
      AND r.`publication_policy_ref_json` = NEW.`publication_policy_ref_json`
      AND r.`publication_pipeline_ref_json` = NEW.`publication_pipeline_ref_json`
      AND json_extract(r.`publication_pipeline_ref_json`, '$.identity')
        LIKE 'schedio-publication-pipeline-v2:%'
      AND NEW.`pack_ref_json` = json_object(
        'id', r.`pack_id`,
        'version', r.`pack_version`,
        'contractVersion', r.`pack_contract_version`,
        'implementationDigest', r.`pack_implementation_digest`
      )
  ) THEN RAISE(ABORT, 'PUBLICATION_PIPELINE_EVIDENCE_MISMATCH') END;
END;--> statement-breakpoint

CREATE TRIGGER `execution_checkpoint_publication_pipeline_insert_guard`
BEFORE INSERT ON `execution_checkpoints`
WHEN NEW.`result_validator_version` LIKE 'schedio-publication-pipeline-v2:%'
BEGIN
  SELECT CASE WHEN
    NEW.`publication_policy_ref_json` IS NULL
    OR NEW.`publication_pipeline_ref_json` IS NULL
    OR json_extract(NEW.`publication_pipeline_ref_json`, '$.identity')
      <> NEW.`result_validator_version`
    OR json_extract(NEW.`publication_pipeline_ref_json`, '$.declarativePolicyRef')
      <> NEW.`publication_policy_ref_json`
    OR json_extract(NEW.`publication_pipeline_ref_json`, '$.packRef') <> NEW.`pack_ref_json`
  THEN RAISE(ABORT, 'PUBLICATION_PIPELINE_CHECKPOINT_INVALID') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM `execution_runs` AS r
    JOIN `evidence_snapshots` AS e
      ON e.`id` = NEW.`evidence_snapshot_id`
     AND e.`run_id` = r.`id`
    WHERE r.`id` = NEW.`run_id`
      AND r.`automation_id` = NEW.`automation_id`
      AND e.`automation_id` = NEW.`automation_id`
      AND r.`checkpoint_id` = NEW.`id`
      AND r.`evidence_snapshot_id` = e.`id`
      AND r.`domain_definition_version` = NEW.`domain_definition_version`
      AND e.`domain_definition_version` = NEW.`domain_definition_version`
      AND r.`publication_policy_ref_json` = NEW.`publication_policy_ref_json`
      AND e.`publication_policy_ref_json` = NEW.`publication_policy_ref_json`
      AND r.`publication_pipeline_ref_json` = NEW.`publication_pipeline_ref_json`
      AND e.`publication_pipeline_ref_json` = NEW.`publication_pipeline_ref_json`
      AND NEW.`pack_ref_json` = json_object(
        'id', r.`pack_id`,
        'version', r.`pack_version`,
        'contractVersion', r.`pack_contract_version`,
        'implementationDigest', r.`pack_implementation_digest`
      )
      AND e.`pack_ref_json` = NEW.`pack_ref_json`
  ) THEN RAISE(ABORT, 'PUBLICATION_PIPELINE_CHECKPOINT_PARENT_MISMATCH') END;

  SELECT CASE WHEN NEW.`run_intent_id` IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM `execution_runs` AS r
    JOIN `run_intents` AS i ON i.`id` = NEW.`run_intent_id`
    WHERE r.`id` = NEW.`run_id`
      AND r.`run_intent_id` = i.`id`
      AND i.`automation_id` = NEW.`automation_id`
      AND i.`result_validator_version` = NEW.`result_validator_version`
      AND i.`publication_policy_ref_json` = NEW.`publication_policy_ref_json`
      AND i.`publication_pipeline_ref_json` = NEW.`publication_pipeline_ref_json`
      AND i.`pack_ref_json` = NEW.`pack_ref_json`
  ) THEN RAISE(ABORT, 'PUBLICATION_PIPELINE_CHECKPOINT_INTENT_MISMATCH') END;
END;
