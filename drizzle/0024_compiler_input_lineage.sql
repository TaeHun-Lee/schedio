ALTER TABLE `run_intents` ADD `compiler_base_contract_json` text;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `compiler_base_fingerprint` text;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `compiler_derivation_json` text;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `compiler_derivation_fingerprint` text;--> statement-breakpoint
ALTER TABLE `schedule_trigger_definition_versions` ADD `prompt_compiler_version` text DEFAULT 'schedio-prompt-compiler-v3' NOT NULL;--> statement-breakpoint
ALTER TABLE `schedule_trigger_definition_versions` ADD `compiler_base_contract_json` text;--> statement-breakpoint
ALTER TABLE `schedule_trigger_definition_versions` ADD `compiler_base_fingerprint` text;
--> statement-breakpoint
CREATE TRIGGER `schedule_trigger_compiler_lineage_validate_insert`
BEFORE INSERT ON `schedule_trigger_definition_versions`
WHEN
  NEW.`prompt_compiler_version` NOT IN (
    'schedio-prompt-compiler-v2',
    'schedio-prompt-compiler-v3',
    'schedio-prompt-compiler-v3.1'
  )
  OR (NEW.`prompt_compiler_version` = 'schedio-prompt-compiler-v3.1' AND (
    NEW.`compiler_base_contract_json` IS NULL
    OR json_type(NEW.`compiler_base_contract_json`) <> 'object'
    OR json_extract(NEW.`compiler_base_contract_json`, '$.contractVersion') <> 'schedio-prompt-input-v1'
    OR json_extract(NEW.`compiler_base_contract_json`, '$.compilerVersion') <> NEW.`prompt_compiler_version`
    OR json_extract(NEW.`compiler_base_contract_json`, '$.trigger.label') <> NEW.`label`
    OR json(json_extract(NEW.`compiler_base_contract_json`, '$.trigger.contextVariables'))
       <> json(NEW.`context_variables_json`)
    OR NEW.`compiler_base_fingerprint` IS NULL
    OR length(NEW.`compiler_base_fingerprint`) <> 71
    OR substr(NEW.`compiler_base_fingerprint`, 1, 7) <> 'sha256:'
    OR substr(NEW.`compiler_base_fingerprint`, 8) GLOB '*[^0-9a-f]*'
  ))
  OR (NEW.`prompt_compiler_version` IN ('schedio-prompt-compiler-v2', 'schedio-prompt-compiler-v3') AND (
    NEW.`compiler_base_contract_json` IS NOT NULL
    OR NEW.`compiler_base_fingerprint` IS NOT NULL
  ))
BEGIN
  SELECT RAISE(ABORT, 'schedule trigger compiler lineage is invalid');
END;
--> statement-breakpoint
CREATE TRIGGER `schedule_trigger_compiler_lineage_immutable`
BEFORE UPDATE OF `prompt_compiler_version`, `compiler_base_contract_json`, `compiler_base_fingerprint`
ON `schedule_trigger_definition_versions`
BEGIN
  SELECT RAISE(ABORT, 'schedule trigger compiler lineage is immutable');
END;
--> statement-breakpoint
CREATE TRIGGER `run_intent_compiler_lineage_validate_insert`
BEFORE INSERT ON `run_intents`
WHEN
  (NEW.`prompt_compiler_version` = 'schedio-prompt-compiler-v3.1' AND (
    NEW.`compiler_base_contract_json` IS NULL
    OR json_type(NEW.`compiler_base_contract_json`) <> 'object'
    OR NEW.`compiler_base_fingerprint` IS NULL
    OR NEW.`compiler_derivation_json` IS NULL
    OR json_type(NEW.`compiler_derivation_json`) <> 'object'
    OR NEW.`compiler_derivation_fingerprint` IS NULL
    OR json_type(NEW.`execution_input_json`) <> 'object'
    OR json_extract(NEW.`execution_input_json`, '$.compilerInputContract.compilerVersion') <> NEW.`prompt_compiler_version`
    OR json_extract(NEW.`execution_input_json`, '$.compilerBaseContract.compilerVersion') <> NEW.`prompt_compiler_version`
    OR json(json_extract(NEW.`execution_input_json`, '$.compilerBaseContract'))
       <> json(NEW.`compiler_base_contract_json`)
    OR json_extract(NEW.`execution_input_json`, '$.compilerBaseFingerprint') <> NEW.`compiler_base_fingerprint`
    OR json(json_extract(NEW.`execution_input_json`, '$.compilerDerivation'))
       <> json(NEW.`compiler_derivation_json`)
    OR json_extract(NEW.`execution_input_json`, '$.compilerDerivationFingerprint') <> NEW.`compiler_derivation_fingerprint`
    OR json_extract(NEW.`compiler_derivation_json`, '$.contractVersion') <> 'schedio-prompt-derivation-v1'
    OR json_extract(NEW.`compiler_derivation_json`, '$.compilerVersion') <> NEW.`prompt_compiler_version`
    OR json_extract(NEW.`compiler_derivation_json`, '$.baseCompilerInputFingerprint') <> NEW.`compiler_base_fingerprint`
    OR json_extract(NEW.`compiler_derivation_json`, '$.resolvedCompilerInputFingerprint')
       <> json_extract(NEW.`execution_input_json`, '$.compilerInputFingerprint')
    OR json_extract(NEW.`compiler_derivation_json`, '$.promptVersionId') <> NEW.`prompt_version_id`
    OR json_extract(NEW.`compiler_derivation_json`, '$.memorySnapshotId') <> NEW.`memory_snapshot_id`
    OR length(NEW.`compiler_base_fingerprint`) <> 71
    OR substr(NEW.`compiler_base_fingerprint`, 1, 7) <> 'sha256:'
    OR substr(NEW.`compiler_base_fingerprint`, 8) GLOB '*[^0-9a-f]*'
    OR length(NEW.`compiler_derivation_fingerprint`) <> 71
    OR substr(NEW.`compiler_derivation_fingerprint`, 1, 7) <> 'sha256:'
    OR substr(NEW.`compiler_derivation_fingerprint`, 8) GLOB '*[^0-9a-f]*'
  ))
  OR (NEW.`prompt_compiler_version` IN ('schedio-prompt-compiler-v2', 'schedio-prompt-compiler-v3') AND (
    NEW.`compiler_base_contract_json` IS NOT NULL
    OR NEW.`compiler_base_fingerprint` IS NOT NULL
    OR NEW.`compiler_derivation_json` IS NOT NULL
    OR NEW.`compiler_derivation_fingerprint` IS NOT NULL
  ))
  OR (NEW.`prompt_compiler_version` NOT IN (
    'schedio-prompt-compiler-v2',
    'schedio-prompt-compiler-v3',
    'schedio-prompt-compiler-v3.1'
  ))
  OR (NEW.`trigger_type` = 'schedule' AND NEW.`prompt_compiler_version` = 'schedio-prompt-compiler-v3.1' AND NOT EXISTS (
    SELECT 1 FROM `schedule_trigger_definition_versions` AS version
    WHERE version.`id` = NEW.`trigger_version_id`
      AND version.`prompt_compiler_version` = NEW.`prompt_compiler_version`
      AND version.`compiler_base_contract_json` = NEW.`compiler_base_contract_json`
      AND version.`compiler_base_fingerprint` = NEW.`compiler_base_fingerprint`
  ))
BEGIN
  SELECT RAISE(ABORT, 'run intent compiler lineage is invalid');
END;
--> statement-breakpoint
CREATE TRIGGER `run_intent_compiler_lineage_immutable`
BEFORE UPDATE OF
  `compiler_base_contract_json`, `compiler_base_fingerprint`,
  `compiler_derivation_json`, `compiler_derivation_fingerprint`
ON `run_intents`
BEGIN
  SELECT RAISE(ABORT, 'run intent compiler lineage is immutable');
END;
