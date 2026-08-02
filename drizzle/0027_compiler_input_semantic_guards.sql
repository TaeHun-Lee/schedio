CREATE TRIGGER `run_intent_compiler_lineage_v31_semantics_insert`
BEFORE INSERT ON `run_intents`
WHEN NEW.`prompt_compiler_version` = 'schedio-prompt-compiler-v3.1' AND (
  json_extract(NEW.`execution_input_json`, '$.capturedAt')
    IS NOT json_extract(NEW.`execution_input_json`, '$.compilerInputContract.trigger.capturedAt')
  OR json_extract(NEW.`execution_input_json`, '$.source')
    IS NOT json_extract(NEW.`execution_input_json`, '$.compilerInputContract.trigger.source')
  OR json_extract(NEW.`execution_input_json`, '$.source')
    IS NOT CASE NEW.`trigger_type` WHEN 'schedule' THEN 'scheduled' ELSE NEW.`trigger_type` END

  OR json_type(NEW.`execution_input_json`, '$.variables.automationPurpose') IS NOT 'text'
  OR json_extract(NEW.`execution_input_json`, '$.variables.automationPurpose')
    IS NOT json_extract(NEW.`execution_input_json`, '$.compilerInputContract.automation.description')
  OR json_type(NEW.`execution_input_json`, '$.variables.outputTemplate') IS NOT 'text'
  OR json_extract(NEW.`execution_input_json`, '$.variables.outputTemplate')
    IS NOT json_extract(NEW.`execution_input_json`, '$.compilerInputContract.automation.outputTemplate')
  OR json_type(NEW.`execution_input_json`, '$.variables.timezone') IS NOT 'text'
  OR length(json_extract(NEW.`execution_input_json`, '$.variables.timezone')) < 1
  OR (
    NEW.`scheduled_for` IS NULL
    AND json_type(NEW.`execution_input_json`, '$.variables.scheduledFor') IS NOT NULL
  )
  OR (
    NEW.`scheduled_for` IS NOT NULL
    AND (
      json_type(NEW.`execution_input_json`, '$.variables.scheduledFor') IS NOT 'text'
      OR json_extract(NEW.`execution_input_json`, '$.variables.scheduledFor') IS NOT NEW.`scheduled_for`
    )
  )
  OR NOT EXISTS (
    SELECT 1 FROM `automations` AS automation
    WHERE automation.`id` = NEW.`automation_id`
      AND automation.`description`
        = json_extract(NEW.`execution_input_json`, '$.variables.automationPurpose')
      AND automation.`output_template`
        = json_extract(NEW.`execution_input_json`, '$.variables.outputTemplate')
      AND (
        NEW.`trigger_type` = 'schedule'
        OR automation.`timezone` = json_extract(NEW.`execution_input_json`, '$.variables.timezone')
      )
  )
  OR (
    NEW.`trigger_type` = 'schedule'
    AND NOT EXISTS (
      SELECT 1 FROM `schedule_trigger_definition_versions` AS version
      WHERE version.`id` = NEW.`trigger_version_id`
        AND version.`trigger_id` = NEW.`trigger_definition_id`
        AND version.`timezone` = json_extract(NEW.`execution_input_json`, '$.variables.timezone')
        AND json(version.`context_variables_json`) = json(NEW.`context_variables_json`)
    )
  )
  OR EXISTS (
    SELECT 1 FROM json_each(NEW.`execution_input_json`, '$.variables') AS variable
    WHERE lower(variable.`key`) LIKE '__schedio_server.%'
       OR (
         lower(variable.`key`) IN (
           'automationpurpose', 'capturedat', 'domaindefinitionversionid',
           'evidencesnapshotid', 'memorysnapshotid', 'outputtemplate',
           'promptversionid', 'scheduledfor', 'timezone',
           'triggerdefinitionid', 'triggerlabel', 'triggerversionid'
         )
         AND variable.`key` NOT IN ('automationPurpose', 'outputTemplate', 'scheduledFor', 'timezone')
       )
  )
  OR EXISTS (
    SELECT 1 FROM json_each(NEW.`payload_json`) AS variable
    WHERE lower(variable.`key`) LIKE '__schedio_server.%'
       OR lower(variable.`key`) IN (
         'automationpurpose', 'capturedat', 'domaindefinitionversionid',
         'evidencesnapshotid', 'memorysnapshotid', 'outputtemplate',
         'promptversionid', 'scheduledfor', 'timezone',
         'triggerdefinitionid', 'triggerlabel', 'triggerversionid'
       )
  )
  OR EXISTS (
    SELECT 1 FROM json_each(NEW.`context_variables_json`) AS variable
    WHERE lower(variable.`key`) LIKE '__schedio_server.%'
       OR lower(variable.`key`) IN (
         'automationpurpose', 'capturedat', 'domaindefinitionversionid',
         'evidencesnapshotid', 'memorysnapshotid', 'outputtemplate',
         'promptversionid', 'scheduledfor', 'timezone',
         'triggerdefinitionid', 'triggerlabel', 'triggerversionid'
       )
  )
  OR EXISTS (
    SELECT 1 FROM (
      SELECT json_type(NEW.`execution_input_json`, '$.compilerInputContract.prompt.id') AS kind,
        json_extract(NEW.`execution_input_json`, '$.compilerInputContract.prompt.id') AS value
      UNION ALL SELECT json_type(NEW.`execution_input_json`, '$.compilerInputContract.domain.definitionVersionId'),
        json_extract(NEW.`execution_input_json`, '$.compilerInputContract.domain.definitionVersionId')
      UNION ALL SELECT json_type(NEW.`execution_input_json`, '$.compilerInputContract.memory.snapshotId'),
        json_extract(NEW.`execution_input_json`, '$.compilerInputContract.memory.snapshotId')
      UNION ALL SELECT json_type(NEW.`execution_input_json`, '$.compilerInputContract.evidence.snapshotId'),
        json_extract(NEW.`execution_input_json`, '$.compilerInputContract.evidence.snapshotId')
      UNION ALL SELECT json_type(NEW.`execution_input_json`, '$.compilerInputContract.trigger.scheduledFor'),
        json_extract(NEW.`execution_input_json`, '$.compilerInputContract.trigger.scheduledFor')
      UNION ALL SELECT json_type(NEW.`execution_input_json`, '$.compilerInputContract.previousRun.resultArtifactId'),
        json_extract(NEW.`execution_input_json`, '$.compilerInputContract.previousRun.resultArtifactId')
      UNION ALL SELECT json_type(NEW.`execution_input_json`, '$.compilerBaseContract.prompt.id'),
        json_extract(NEW.`execution_input_json`, '$.compilerBaseContract.prompt.id')
      UNION ALL SELECT json_type(NEW.`execution_input_json`, '$.compilerBaseContract.domain.definitionVersionId'),
        json_extract(NEW.`execution_input_json`, '$.compilerBaseContract.domain.definitionVersionId')
      UNION ALL SELECT json_type(NEW.`execution_input_json`, '$.compilerBaseContract.memory.snapshotId'),
        json_extract(NEW.`execution_input_json`, '$.compilerBaseContract.memory.snapshotId')
      UNION ALL SELECT json_type(NEW.`execution_input_json`, '$.compilerBaseContract.evidence.snapshotId'),
        json_extract(NEW.`execution_input_json`, '$.compilerBaseContract.evidence.snapshotId')
      UNION ALL SELECT json_type(NEW.`execution_input_json`, '$.compilerBaseContract.trigger.scheduledFor'),
        json_extract(NEW.`execution_input_json`, '$.compilerBaseContract.trigger.scheduledFor')
      UNION ALL SELECT json_type(NEW.`execution_input_json`, '$.compilerBaseContract.previousRun.resultArtifactId'),
        json_extract(NEW.`execution_input_json`, '$.compilerBaseContract.previousRun.resultArtifactId')
      UNION ALL SELECT json_type(NEW.`compiler_derivation_json`, '$.triggerDefinitionId'),
        json_extract(NEW.`compiler_derivation_json`, '$.triggerDefinitionId')
      UNION ALL SELECT json_type(NEW.`compiler_derivation_json`, '$.triggerVersionId'),
        json_extract(NEW.`compiler_derivation_json`, '$.triggerVersionId')
      UNION ALL SELECT json_type(NEW.`compiler_derivation_json`, '$.scheduledFor'),
        json_extract(NEW.`compiler_derivation_json`, '$.scheduledFor')
      UNION ALL SELECT json_type(NEW.`compiler_derivation_json`, '$.previousResultArtifactId'),
        json_extract(NEW.`compiler_derivation_json`, '$.previousResultArtifactId')
    ) AS nullable_linkage
    WHERE nullable_linkage.`kind` IS NULL
       OR nullable_linkage.`kind` NOT IN ('null', 'text')
       OR (nullable_linkage.`kind` = 'text' AND length(nullable_linkage.`value`) < 1)
  )
)
BEGIN
  SELECT RAISE(ABORT, 'run intent compiler v3.1 semantic lineage is invalid');
END;
