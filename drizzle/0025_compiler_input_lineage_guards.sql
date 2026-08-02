CREATE TRIGGER `run_intent_compiler_lineage_v31_required_insert`
BEFORE INSERT ON `run_intents`
WHEN NEW.`prompt_compiler_version` = 'schedio-prompt-compiler-v3.1' AND (
  json_type(NEW.`execution_input_json`) IS NULL
  OR json_type(NEW.`execution_input_json`) <> 'object'
  OR json_type(NEW.`execution_input_json`, '$.capturedAt') IS NULL
  OR json_type(NEW.`execution_input_json`, '$.capturedAt') <> 'text'
  OR json_type(NEW.`execution_input_json`, '$.source') IS NULL
  OR json_type(NEW.`execution_input_json`, '$.source') <> 'text'
  OR json_type(NEW.`execution_input_json`, '$.variables') IS NULL
  OR json_type(NEW.`execution_input_json`, '$.variables') <> 'object'

  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract') IS NULL
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract') <> 'object'
  OR json_type(NEW.`execution_input_json`, '$.compilerInputFingerprint') IS NULL
  OR json_type(NEW.`execution_input_json`, '$.compilerInputFingerprint') <> 'text'
  OR length(json_extract(NEW.`execution_input_json`, '$.compilerInputFingerprint')) <> 71
  OR substr(json_extract(NEW.`execution_input_json`, '$.compilerInputFingerprint'), 1, 7) <> 'sha256:'
  OR substr(json_extract(NEW.`execution_input_json`, '$.compilerInputFingerprint'), 8) GLOB '*[^0-9a-f]*'

  OR json_type(NEW.`execution_input_json`, '$.compilerBaseContract') IS NULL
  OR json_type(NEW.`execution_input_json`, '$.compilerBaseContract') <> 'object'
  OR json_type(NEW.`execution_input_json`, '$.compilerBaseFingerprint') IS NULL
  OR json_type(NEW.`execution_input_json`, '$.compilerBaseFingerprint') <> 'text'
  OR length(json_extract(NEW.`execution_input_json`, '$.compilerBaseFingerprint')) <> 71
  OR substr(json_extract(NEW.`execution_input_json`, '$.compilerBaseFingerprint'), 1, 7) <> 'sha256:'
  OR substr(json_extract(NEW.`execution_input_json`, '$.compilerBaseFingerprint'), 8) GLOB '*[^0-9a-f]*'
  OR json_type(NEW.`compiler_base_contract_json`) IS NULL
  OR json_type(NEW.`compiler_base_contract_json`) <> 'object'
  OR NEW.`compiler_base_fingerprint` IS NULL
  OR json(json_extract(NEW.`execution_input_json`, '$.compilerBaseContract'))
     IS NOT json(NEW.`compiler_base_contract_json`)
  OR json_extract(NEW.`execution_input_json`, '$.compilerBaseFingerprint')
     IS NOT NEW.`compiler_base_fingerprint`

  OR json_type(NEW.`execution_input_json`, '$.compilerDerivation') IS NULL
  OR json_type(NEW.`execution_input_json`, '$.compilerDerivation') <> 'object'
  OR json_type(NEW.`execution_input_json`, '$.compilerDerivationFingerprint') IS NULL
  OR json_type(NEW.`execution_input_json`, '$.compilerDerivationFingerprint') <> 'text'
  OR length(json_extract(NEW.`execution_input_json`, '$.compilerDerivationFingerprint')) <> 71
  OR substr(json_extract(NEW.`execution_input_json`, '$.compilerDerivationFingerprint'), 1, 7) <> 'sha256:'
  OR substr(json_extract(NEW.`execution_input_json`, '$.compilerDerivationFingerprint'), 8) GLOB '*[^0-9a-f]*'
  OR json_type(NEW.`compiler_derivation_json`) IS NULL
  OR json_type(NEW.`compiler_derivation_json`) <> 'object'
  OR NEW.`compiler_derivation_fingerprint` IS NULL
  OR json(json_extract(NEW.`execution_input_json`, '$.compilerDerivation'))
     IS NOT json(NEW.`compiler_derivation_json`)
  OR json_extract(NEW.`execution_input_json`, '$.compilerDerivationFingerprint')
     IS NOT NEW.`compiler_derivation_fingerprint`

  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.contractVersion') IS NULL
  OR json_extract(NEW.`execution_input_json`, '$.compilerInputContract.contractVersion')
     IS NOT 'schedio-prompt-input-v1'
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.compilerVersion') IS NULL
  OR json_extract(NEW.`execution_input_json`, '$.compilerInputContract.compilerVersion')
     IS NOT NEW.`prompt_compiler_version`
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.prompt.state') IS NULL
  OR json_extract(NEW.`execution_input_json`, '$.compilerInputContract.prompt.state') IS NOT 'pinned'
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.prompt.id') IS NULL
  OR json_extract(NEW.`execution_input_json`, '$.compilerInputContract.prompt.id') IS NOT NEW.`prompt_version_id`
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.memory.state') IS NULL
  OR json_extract(NEW.`execution_input_json`, '$.compilerInputContract.memory.state') IS NOT 'pinned'
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.memory.snapshotId') IS NULL
  OR json_extract(NEW.`execution_input_json`, '$.compilerInputContract.memory.snapshotId')
     IS NOT NEW.`memory_snapshot_id`
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.domain.state') IS NULL
  OR json_extract(NEW.`execution_input_json`, '$.compilerInputContract.domain.state') IS NOT 'pinned'
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.domain.definitionVersionId') IS NULL
  OR json_extract(NEW.`execution_input_json`, '$.compilerInputContract.domain.definitionVersionId')
     IS NOT NEW.`domain_definition_version_id`
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.evidence.state') IS NULL
  OR json_extract(NEW.`execution_input_json`, '$.compilerInputContract.evidence.state') IS NOT 'pinned'
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.evidence.snapshotId') IS NULL
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.evidence.snapshotId') <> 'text'
  OR length(json_extract(NEW.`execution_input_json`, '$.compilerInputContract.evidence.snapshotId')) < 1
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.trigger.scheduledFor') IS NULL
  OR json_extract(NEW.`execution_input_json`, '$.compilerInputContract.trigger.scheduledFor')
     IS NOT NEW.`scheduled_for`
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.trigger.label') IS NULL
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.trigger.label') <> 'text'
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.trigger.capturedAt') IS NULL
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.trigger.capturedAt') <> 'text'
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.trigger.source') IS NULL
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.trigger.source') <> 'text'
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.trigger.contextVariables') IS NULL
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.trigger.contextVariables') <> 'object'
  OR json(json_extract(NEW.`execution_input_json`, '$.compilerInputContract.trigger.contextVariables'))
     IS NOT json(NEW.`context_variables_json`)
  OR json_type(NEW.`execution_input_json`, '$.compilerBaseContract.contractVersion') IS NULL
  OR json_extract(NEW.`execution_input_json`, '$.compilerBaseContract.contractVersion')
     IS NOT 'schedio-prompt-input-v1'
  OR json_type(NEW.`execution_input_json`, '$.compilerBaseContract.compilerVersion') IS NULL
  OR json_extract(NEW.`execution_input_json`, '$.compilerBaseContract.compilerVersion')
     IS NOT NEW.`prompt_compiler_version`
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.previousRun') IS NULL
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.previousRun') <> 'object'
  OR json_type(NEW.`execution_input_json`, '$.compilerInputContract.previousRun.resultArtifactId') IS NULL

  OR json_type(NEW.`compiler_derivation_json`, '$.contractVersion') IS NULL
  OR json_extract(NEW.`compiler_derivation_json`, '$.contractVersion')
     IS NOT 'schedio-prompt-derivation-v1'
  OR json_type(NEW.`compiler_derivation_json`, '$.compilerVersion') IS NULL
  OR json_extract(NEW.`compiler_derivation_json`, '$.compilerVersion')
     IS NOT NEW.`prompt_compiler_version`
  OR json_type(NEW.`compiler_derivation_json`, '$.baseCompilerInputFingerprint') IS NULL
  OR json_extract(NEW.`compiler_derivation_json`, '$.baseCompilerInputFingerprint')
     IS NOT NEW.`compiler_base_fingerprint`
  OR json_type(NEW.`compiler_derivation_json`, '$.resolvedCompilerInputFingerprint') IS NULL
  OR json_extract(NEW.`compiler_derivation_json`, '$.resolvedCompilerInputFingerprint')
     IS NOT json_extract(NEW.`execution_input_json`, '$.compilerInputFingerprint')
  OR json_type(NEW.`compiler_derivation_json`, '$.promptVersionId') IS NULL
  OR json_extract(NEW.`compiler_derivation_json`, '$.promptVersionId') IS NOT NEW.`prompt_version_id`
  OR json_type(NEW.`compiler_derivation_json`, '$.memorySnapshotId') IS NULL
  OR json_extract(NEW.`compiler_derivation_json`, '$.memorySnapshotId') IS NOT NEW.`memory_snapshot_id`
  OR json_type(NEW.`compiler_derivation_json`, '$.evidenceSnapshotId') IS NULL
  OR json_extract(NEW.`compiler_derivation_json`, '$.evidenceSnapshotId')
     IS NOT json_extract(NEW.`execution_input_json`, '$.compilerInputContract.evidence.snapshotId')
  OR json_type(NEW.`compiler_derivation_json`, '$.triggerDefinitionId') IS NULL
  OR json_extract(NEW.`compiler_derivation_json`, '$.triggerDefinitionId') IS NOT NEW.`trigger_definition_id`
  OR json_type(NEW.`compiler_derivation_json`, '$.triggerVersionId') IS NULL
  OR json_extract(NEW.`compiler_derivation_json`, '$.triggerVersionId') IS NOT NEW.`trigger_version_id`
  OR json_type(NEW.`compiler_derivation_json`, '$.scheduledFor') IS NULL
  OR json_extract(NEW.`compiler_derivation_json`, '$.scheduledFor') IS NOT NEW.`scheduled_for`
  OR json_type(NEW.`compiler_derivation_json`, '$.previousResultArtifactId') IS NULL
  OR json_extract(NEW.`compiler_derivation_json`, '$.previousResultArtifactId')
     IS NOT json_extract(NEW.`execution_input_json`, '$.compilerInputContract.previousRun.resultArtifactId')
)
BEGIN
  SELECT RAISE(ABORT, 'run intent compiler v3.1 required lineage is invalid');
END;
