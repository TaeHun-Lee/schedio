ALTER TABLE `domain_definition_versions` ADD `evidence_quality_policy_digest` text;--> statement-breakpoint
ALTER TABLE `domain_definition_versions` ADD `evidence_quality_evaluator_version` text;
--> statement-breakpoint
UPDATE `domain_definition_versions`
SET `evidence_quality_policy_digest` = 'sha256:31af5bee0a7358c0624654c1de35dd2fac22fbb6714a6d6bbfe08a3fea855b19',
    `evidence_quality_evaluator_version` = 'schedio-evidence-quality-evaluator-v1'
WHERE `evidence_quality_policy_json` = '{"contractVersion":"1.0","policyVersion":"safe-default-v1","actions":{"missingRequired":"data_insufficient","failedRequired":"data_insufficient","staleRequired":"data_insufficient","unknownFreshness":"data_insufficient","adapterRefMismatch":"fail"}}';
--> statement-breakpoint
CREATE TRIGGER `domain_definition_quality_identity_required`
BEFORE INSERT ON `domain_definition_versions`
WHEN (NEW.`evidence_quality_policy_digest` IS NULL AND NEW.`evidence_quality_evaluator_version` IS NOT NULL)
	OR (NEW.`evidence_quality_policy_digest` IS NOT NULL AND NEW.`evidence_quality_evaluator_version` IS NULL)
	OR (NEW.`evidence_quality_policy_digest` IS NOT NULL AND (
		length(NEW.`evidence_quality_policy_digest`) <> 71
		OR substr(NEW.`evidence_quality_policy_digest`, 1, 7) <> 'sha256:'
		OR substr(NEW.`evidence_quality_policy_digest`, 8) GLOB '*[^0-9a-f]*'
		OR NEW.`evidence_quality_evaluator_version` <> 'schedio-evidence-quality-evaluator-v1'
		OR json_type(NEW.`evidence_quality_policy_json`) <> 'object'
		OR json_extract(NEW.`evidence_quality_policy_json`, '$.contractVersion') <> '1.0'
		OR typeof(json_extract(NEW.`evidence_quality_policy_json`, '$.policyVersion')) <> 'text'
	))
BEGIN
	SELECT RAISE(ABORT, 'domain definition quality policy identity is invalid');
END;
--> statement-breakpoint
CREATE TRIGGER `domain_definition_quality_identity_immutable`
BEFORE UPDATE OF `evidence_quality_policy_digest`, `evidence_quality_evaluator_version`
ON `domain_definition_versions`
WHEN NEW.`evidence_quality_policy_digest` IS NOT OLD.`evidence_quality_policy_digest`
	OR NEW.`evidence_quality_evaluator_version` IS NOT OLD.`evidence_quality_evaluator_version`
BEGIN
	SELECT RAISE(ABORT, 'domain definition quality policy identity is immutable');
END;
--> statement-breakpoint
DROP TRIGGER `run_intents_quality_lineage_valid`;
--> statement-breakpoint
CREATE TRIGGER `run_intents_quality_lineage_valid`
BEFORE INSERT ON `run_intents`
WHEN NEW.`quality_policy_ref_json` IS NULL
	OR json_type(NEW.`quality_policy_ref_json`) <> 'object'
	OR length(json_extract(NEW.`quality_policy_ref_json`, '$.policyDigest')) <> 71
	OR substr(json_extract(NEW.`quality_policy_ref_json`, '$.policyDigest'), 1, 7) <> 'sha256:'
	OR substr(json_extract(NEW.`quality_policy_ref_json`, '$.policyDigest'), 8) GLOB '*[^0-9a-f]*'
	OR json_extract(NEW.`quality_policy_ref_json`, '$.evaluatorVersion') <> 'schedio-evidence-quality-evaluator-v1'
	OR NEW.`evidence_quality_decision_json` IS NULL
	OR json_type(NEW.`evidence_quality_decision_json`) <> 'object'
	OR json_extract(NEW.`evidence_quality_decision_json`, '$.outcome') NOT IN ('pass', 'fail', 'data_insufficient')
	OR json_extract(NEW.`evidence_quality_decision_json`, '$.policyRef') <> json(NEW.`quality_policy_ref_json`)
	OR NOT EXISTS (
		SELECT 1 FROM `domain_definition_versions` AS domain_version
		WHERE domain_version.`id` = NEW.`domain_definition_version_id`
			AND domain_version.`automation_id` = NEW.`automation_id`
			AND domain_version.`version` = NEW.`domain_definition_version`
			AND domain_version.`evidence_quality_policy_digest` IS NOT NULL
			AND domain_version.`evidence_quality_evaluator_version` IS NOT NULL
			AND json_extract(NEW.`quality_policy_ref_json`, '$.domainDefinitionVersionId') = domain_version.`id`
			AND json_extract(NEW.`quality_policy_ref_json`, '$.domainDefinitionVersion') = domain_version.`version`
			AND json_extract(NEW.`quality_policy_ref_json`, '$.contractVersion') = json_extract(domain_version.`evidence_quality_policy_json`, '$.contractVersion')
			AND json_extract(NEW.`quality_policy_ref_json`, '$.policyVersion') = json_extract(domain_version.`evidence_quality_policy_json`, '$.policyVersion')
			AND json_extract(NEW.`quality_policy_ref_json`, '$.policyDigest') = domain_version.`evidence_quality_policy_digest`
			AND json_extract(NEW.`quality_policy_ref_json`, '$.evaluatorVersion') = domain_version.`evidence_quality_evaluator_version`
	)
BEGIN
	SELECT RAISE(ABORT, 'run intent evidence quality lineage is invalid');
END;
