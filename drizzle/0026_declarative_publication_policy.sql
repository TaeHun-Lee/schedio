ALTER TABLE `domain_definition_versions` ADD `declarative_publication_policy_json` text;--> statement-breakpoint
ALTER TABLE `domain_definition_versions` ADD `declarative_publication_policy_digest` text;--> statement-breakpoint
ALTER TABLE `domain_definition_versions` ADD `declarative_publication_evaluator_version` text;--> statement-breakpoint
ALTER TABLE `execution_checkpoints` ADD `publication_policy_ref_json` text;--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `publication_policy_ref_json` text;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `publication_policy_ref_json` text;--> statement-breakpoint

UPDATE domain_definition_versions
SET declarative_publication_policy_json = '{"contractVersion":"1.0","maximumClaimCount":100,"maximumStaleEvidenceCount":100,"maximumUnknownEvidenceCount":100,"minimumCitationCoverage":1,"minimumClaimCount":0,"policyVersion":"safe-generic-v1","requiredSections":[],"staleEvidenceOverflowOutcome":"data_insufficient","unknownEvidenceOverflowOutcome":"data_insufficient"}',
    declarative_publication_policy_digest = 'sha256:bab3010a6086e4524a90985b4d6568945ea0193ba8de62f0c5524c22203b1bd7',
    declarative_publication_evaluator_version = 'schedio-declarative-publication-evaluator-v1'
WHERE declarative_publication_policy_json IS NULL
  AND declarative_publication_policy_digest IS NULL
  AND declarative_publication_evaluator_version IS NULL;--> statement-breakpoint

CREATE TRIGGER domain_definition_publication_policy_insert_guard
BEFORE INSERT ON domain_definition_versions
WHEN NEW.declarative_publication_policy_json IS NOT NULL
  OR NEW.declarative_publication_policy_digest IS NOT NULL
  OR NEW.declarative_publication_evaluator_version IS NOT NULL
BEGIN
  SELECT CASE WHEN
    NEW.declarative_publication_policy_json IS NULL
    OR NEW.declarative_publication_policy_digest IS NULL
    OR NEW.declarative_publication_evaluator_version IS NULL
    OR json_valid(NEW.declarative_publication_policy_json) = 0
    OR json_type(NEW.declarative_publication_policy_json, '$') IS NOT 'object'
    OR json_type(NEW.declarative_publication_policy_json, '$.contractVersion') IS NOT 'text'
    OR json_extract(NEW.declarative_publication_policy_json, '$.contractVersion') != '1.0'
    OR json_type(NEW.declarative_publication_policy_json, '$.policyVersion') IS NOT 'text'
    OR length(json_extract(NEW.declarative_publication_policy_json, '$.policyVersion')) NOT BETWEEN 1 AND 80
    OR json_extract(NEW.declarative_publication_policy_json, '$.policyVersion') GLOB '*[^A-Za-z0-9._-]*'
    OR json_type(NEW.declarative_publication_policy_json, '$.minimumCitationCoverage') IS NULL
    OR json_type(NEW.declarative_publication_policy_json, '$.minimumCitationCoverage') NOT IN ('integer','real')
    OR json_extract(NEW.declarative_publication_policy_json, '$.minimumCitationCoverage') NOT BETWEEN 0 AND 1
    OR json_type(NEW.declarative_publication_policy_json, '$.maximumStaleEvidenceCount') IS NOT 'integer'
    OR json_extract(NEW.declarative_publication_policy_json, '$.maximumStaleEvidenceCount') NOT BETWEEN 0 AND 100
    OR json_type(NEW.declarative_publication_policy_json, '$.maximumUnknownEvidenceCount') IS NOT 'integer'
    OR json_extract(NEW.declarative_publication_policy_json, '$.maximumUnknownEvidenceCount') NOT BETWEEN 0 AND 100
    OR json_type(NEW.declarative_publication_policy_json, '$.minimumClaimCount') IS NOT 'integer'
    OR json_extract(NEW.declarative_publication_policy_json, '$.minimumClaimCount') NOT BETWEEN 0 AND 100
    OR json_type(NEW.declarative_publication_policy_json, '$.maximumClaimCount') IS NOT 'integer'
    OR json_extract(NEW.declarative_publication_policy_json, '$.maximumClaimCount') NOT BETWEEN 0 AND 100
    OR json_extract(NEW.declarative_publication_policy_json, '$.minimumClaimCount') > json_extract(NEW.declarative_publication_policy_json, '$.maximumClaimCount')
    OR json_type(NEW.declarative_publication_policy_json, '$.staleEvidenceOverflowOutcome') IS NOT 'text'
    OR json_extract(NEW.declarative_publication_policy_json, '$.staleEvidenceOverflowOutcome') NOT IN ('blocked','data_insufficient')
    OR json_type(NEW.declarative_publication_policy_json, '$.unknownEvidenceOverflowOutcome') IS NOT 'text'
    OR json_extract(NEW.declarative_publication_policy_json, '$.unknownEvidenceOverflowOutcome') NOT IN ('blocked','data_insufficient')
    OR json_type(NEW.declarative_publication_policy_json, '$.requiredSections') IS NOT 'array'
    OR json_array_length(json_extract(NEW.declarative_publication_policy_json, '$.requiredSections')) > 20
    OR EXISTS (
      SELECT 1 FROM json_each(NEW.declarative_publication_policy_json)
      WHERE key NOT IN (
        'contractVersion','policyVersion','minimumCitationCoverage','maximumStaleEvidenceCount',
        'staleEvidenceOverflowOutcome','maximumUnknownEvidenceCount','unknownEvidenceOverflowOutcome',
        'minimumClaimCount','maximumClaimCount','requiredSections'
      )
    )
    OR EXISTS (
      SELECT 1 FROM json_each(NEW.declarative_publication_policy_json, '$.requiredSections') AS section
      WHERE json_type(section.value, '$') IS NOT 'object'
        OR json_type(section.value, '$.pointer') IS NOT 'text'
        OR length(json_extract(section.value, '$.pointer')) > 1024
        OR (json_extract(section.value, '$.pointer') != '' AND json_extract(section.value, '$.pointer') NOT LIKE '/%')
        OR json_extract(section.value, '$.pointer') GLOB '*[<>]*'
        OR instr(replace(replace(json_extract(section.value, '$.pointer'), '~0', ''), '~1', ''), '~') > 0
        OR (length(json_extract(section.value, '$.pointer')) - length(replace(json_extract(section.value, '$.pointer'), '/', ''))) > 16
        OR json_extract(section.value, '$.pointer') LIKE '%/__proto__/%'
        OR json_extract(section.value, '$.pointer') LIKE '%/__proto__'
        OR json_extract(section.value, '$.pointer') LIKE '%/prototype/%'
        OR json_extract(section.value, '$.pointer') LIKE '%/prototype'
        OR json_extract(section.value, '$.pointer') LIKE '%/constructor/%'
        OR json_extract(section.value, '$.pointer') LIKE '%/constructor'
        OR json_type(section.value, '$.operator') IS NOT 'text'
        OR json_extract(section.value, '$.operator') NOT IN ('exists','non_empty','min_items')
        OR (json_extract(section.value, '$.operator') = 'min_items' AND (
          json_type(section.value, '$.minItems') IS NOT 'integer'
          OR json_extract(section.value, '$.minItems') NOT BETWEEN 1 AND 100
        ))
        OR (json_extract(section.value, '$.operator') != 'min_items' AND json_type(section.value, '$.minItems') IS NOT NULL)
        OR EXISTS (
          SELECT 1 FROM json_each(section.value) AS member
          WHERE member.key NOT IN ('pointer','operator','minItems')
        )
    )
    OR length(NEW.declarative_publication_policy_digest) != 71
    OR NEW.declarative_publication_policy_digest NOT GLOB 'sha256:[0-9a-f]*'
    OR substr(NEW.declarative_publication_policy_digest, 8) GLOB '*[^0-9a-f]*'
    OR NEW.declarative_publication_evaluator_version != 'schedio-declarative-publication-evaluator-v1'
  THEN RAISE(ABORT, 'DECLARATIVE_PUBLICATION_POLICY_INVALID') END;
END;--> statement-breakpoint

CREATE TRIGGER domain_definition_publication_policy_immutable
BEFORE UPDATE OF declarative_publication_policy_json, declarative_publication_policy_digest,
  declarative_publication_evaluator_version ON domain_definition_versions
WHEN NOT (
  NEW.declarative_publication_policy_json IS OLD.declarative_publication_policy_json
  AND NEW.declarative_publication_policy_digest IS OLD.declarative_publication_policy_digest
  AND NEW.declarative_publication_evaluator_version IS OLD.declarative_publication_evaluator_version
)
BEGIN
  SELECT RAISE(ABORT, 'DECLARATIVE_PUBLICATION_POLICY_IMMUTABLE');
END;--> statement-breakpoint

CREATE TRIGGER execution_run_publication_policy_ref_immutable
BEFORE UPDATE OF publication_policy_ref_json ON execution_runs
WHEN NOT (NEW.publication_policy_ref_json IS OLD.publication_policy_ref_json)
BEGIN SELECT RAISE(ABORT, 'PUBLICATION_POLICY_REF_IMMUTABLE'); END;--> statement-breakpoint

CREATE TRIGGER run_intent_publication_policy_ref_immutable
BEFORE UPDATE OF publication_policy_ref_json ON run_intents
WHEN NOT (NEW.publication_policy_ref_json IS OLD.publication_policy_ref_json)
BEGIN SELECT RAISE(ABORT, 'PUBLICATION_POLICY_REF_IMMUTABLE'); END;--> statement-breakpoint

CREATE TRIGGER execution_checkpoint_publication_policy_ref_immutable
BEFORE UPDATE OF publication_policy_ref_json ON execution_checkpoints
WHEN NOT (NEW.publication_policy_ref_json IS OLD.publication_policy_ref_json)
BEGIN SELECT RAISE(ABORT, 'PUBLICATION_POLICY_REF_IMMUTABLE'); END;
