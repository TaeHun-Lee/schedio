CREATE TRIGGER `domain_definition_memory_ui_contract_v2`
BEFORE INSERT ON `domain_definition_versions`
WHEN CASE
	WHEN NEW.`memory_ui_schema_json` IS NULL OR json_valid(NEW.`memory_ui_schema_json`) <> 1 THEN 1
	ELSE
		json_type(NEW.`memory_ui_schema_json`) <> 'object'
		OR EXISTS (
			SELECT 1 FROM json_each(NEW.`memory_ui_schema_json`)
			WHERE key NOT IN ('contractVersion','title','description','recordViews','actions')
		)
		OR json_extract(NEW.`memory_ui_schema_json`, '$.contractVersion') <> '1.0'
		OR typeof(json_extract(NEW.`memory_ui_schema_json`, '$.title')) <> 'text'
		OR length(trim(json_extract(NEW.`memory_ui_schema_json`, '$.title'))) NOT BETWEEN 1 AND 120
		OR (
			json_type(NEW.`memory_ui_schema_json`, '$.description') IS NOT NULL
			AND (
				json_type(NEW.`memory_ui_schema_json`, '$.description') <> 'text'
				OR length(json_extract(NEW.`memory_ui_schema_json`, '$.description')) > 500
			)
		)
		OR json_type(NEW.`memory_ui_schema_json`, '$.recordViews') <> 'array'
		OR json_array_length(NEW.`memory_ui_schema_json`, '$.recordViews') > 12
		OR json_type(NEW.`memory_ui_schema_json`, '$.actions') <> 'array'
		OR json_array_length(NEW.`memory_ui_schema_json`, '$.actions') > 8
		OR EXISTS (
			SELECT 1 FROM json_each(NEW.`memory_ui_schema_json`, '$.recordViews') AS view
			WHERE view.type <> 'object'
				OR json_type(view.value, '$.id') <> 'text'
				OR length(trim(json_extract(view.value, '$.id'))) NOT BETWEEN 1 AND 80
				OR json_type(view.value, '$.title') <> 'text'
				OR length(trim(json_extract(view.value, '$.title'))) NOT BETWEEN 1 AND 120
				OR json_type(view.value, '$.columns') <> 'array'
				OR json_array_length(view.value, '$.columns') NOT BETWEEN 1 AND 16
				OR (json_type(view.value, '$.editFields') IS NOT NULL AND json_type(view.value, '$.editFields') <> 'array')
				OR json_array_length(view.value, '$.editFields') > 16
		)
		OR EXISTS (
			SELECT 1
			FROM json_each(NEW.`memory_ui_schema_json`, '$.recordViews') AS view,
				json_each(CASE WHEN view.type = 'object' THEN view.value ELSE '{}' END) AS member
			WHERE member.key NOT IN ('id','title','description','selector','columns','editLabel','editFields')
		)
		OR EXISTS (
			SELECT 1
			FROM json_each(NEW.`memory_ui_schema_json`, '$.recordViews') AS view,
				json_each(CASE WHEN json_type(view.value, '$.columns') = 'array' THEN view.value ELSE '{"columns":[]}' END, '$.columns') AS column
			WHERE column.type <> 'object'
				OR json_type(column.value, '$.id') <> 'text'
				OR json_type(column.value, '$.label') <> 'text'
				OR json_type(column.value, '$.path') <> 'text'
				OR substr(json_extract(column.value, '$.path'), 1, 1) <> '/'
		)
		OR EXISTS (
			SELECT 1
			FROM json_each(NEW.`memory_ui_schema_json`, '$.recordViews') AS view,
				json_each(CASE WHEN json_type(view.value, '$.editFields') = 'array' THEN view.value ELSE '{"editFields":[]}' END, '$.editFields') AS field
			WHERE field.type <> 'object'
				OR json_type(field.value, '$.id') <> 'text'
				OR json_type(field.value, '$.label') <> 'text'
				OR json_type(field.value, '$.control') <> 'text'
				OR json_type(field.value, '$.path') <> 'text'
				OR substr(json_extract(field.value, '$.path'), 1, 7) <> '/value/'
				OR length(json_extract(field.value, '$.path')) <= 7
		)
		OR EXISTS (
			SELECT 1 FROM json_each(NEW.`memory_ui_schema_json`, '$.actions') AS action
			WHERE action.type <> 'object'
				OR json_type(action.value, '$.id') <> 'text'
				OR json_type(action.value, '$.title') <> 'text'
				OR json_type(action.value, '$.submitLabel') <> 'text'
				OR json_type(action.value, '$.inputSchema') <> 'object'
				OR json_type(action.value, '$.fields') <> 'array'
				OR json_array_length(action.value, '$.fields') NOT BETWEEN 1 AND 16
		)
		OR EXISTS (
			SELECT 1
			FROM json_each(NEW.`memory_ui_schema_json`, '$.actions') AS action,
				json_each(CASE WHEN action.type = 'object' THEN action.value ELSE '{}' END) AS member
			WHERE member.key NOT IN ('id','title','description','submitLabel','mappingId','inputSchema','fields')
		)
		OR EXISTS (
			SELECT 1
			FROM json_each(NEW.`memory_ui_schema_json`, '$.actions') AS action,
				json_each(CASE WHEN json_type(action.value, '$.fields') = 'array' THEN action.value ELSE '{"fields":[]}' END, '$.fields') AS field
			WHERE field.type <> 'object'
				OR json_type(field.value, '$.id') <> 'text'
				OR json_type(field.value, '$.label') <> 'text'
				OR json_type(field.value, '$.control') <> 'text'
				OR json_type(field.value, '$.path') <> 'text'
				OR substr(json_extract(field.value, '$.path'), 1, 1) <> '/'
		)
	END
BEGIN
	SELECT RAISE(ABORT, 'domain definition memory UI schema violates contract v2');
END;
