ALTER TABLE `domain_definition_versions` ADD `memory_ui_schema_json` text;
--> statement-breakpoint
CREATE TRIGGER `domain_definition_memory_ui_required`
BEFORE INSERT ON `domain_definition_versions`
WHEN NEW.`memory_ui_schema_json` IS NULL
	OR json_valid(NEW.`memory_ui_schema_json`) <> 1
	OR json_type(NEW.`memory_ui_schema_json`) <> 'object'
	OR json_extract(NEW.`memory_ui_schema_json`, '$.contractVersion') <> '1.0'
	OR typeof(json_extract(NEW.`memory_ui_schema_json`, '$.title')) <> 'text'
	OR json_type(NEW.`memory_ui_schema_json`, '$.recordViews') <> 'array'
	OR json_type(NEW.`memory_ui_schema_json`, '$.actions') <> 'array'
BEGIN
	SELECT RAISE(ABORT, 'domain definition memory UI schema is invalid');
END;
--> statement-breakpoint
CREATE TRIGGER `domain_definition_memory_ui_immutable`
BEFORE UPDATE OF `memory_ui_schema_json`
ON `domain_definition_versions`
WHEN NEW.`memory_ui_schema_json` IS NOT OLD.`memory_ui_schema_json`
BEGIN
	SELECT RAISE(ABORT, 'domain definition memory UI schema is immutable');
END;
--> statement-breakpoint
CREATE TRIGGER `domain_definition_pack_identity_immutable`
BEFORE UPDATE OF `pack_id`, `pack_version`, `pack_contract_version`, `pack_implementation_digest`
ON `domain_definition_versions`
WHEN NEW.`pack_id` IS NOT OLD.`pack_id`
	OR NEW.`pack_version` IS NOT OLD.`pack_version`
	OR NEW.`pack_contract_version` IS NOT OLD.`pack_contract_version`
	OR NEW.`pack_implementation_digest` IS NOT OLD.`pack_implementation_digest`
BEGIN
	SELECT RAISE(ABORT, 'domain definition pack identity is immutable');
END;
