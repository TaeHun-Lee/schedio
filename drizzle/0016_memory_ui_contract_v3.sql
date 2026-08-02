CREATE TRIGGER `domain_definition_memory_ui_contract_v3`
BEFORE INSERT ON `domain_definition_versions`
WHEN CASE
	WHEN NEW.`memory_ui_schema_json` IS NULL OR json_valid(NEW.`memory_ui_schema_json`) <> 1 THEN 0
	ELSE
		length(CAST(NEW.`memory_ui_schema_json` AS BLOB)) > 49152
		OR (SELECT count(*) FROM json_tree(NEW.`memory_ui_schema_json`)) > 2048
		OR json_type(NEW.`memory_ui_schema_json`) IS NOT 'object'
		OR json_type(NEW.`memory_ui_schema_json`, '$.contractVersion') IS NOT 'text'
		OR json_extract(NEW.`memory_ui_schema_json`, '$.contractVersion') IS NOT '1.0'
		OR json_type(NEW.`memory_ui_schema_json`, '$.title') IS NOT 'text'
		OR length(trim(json_extract(NEW.`memory_ui_schema_json`, '$.title'))) NOT BETWEEN 1 AND 120
		OR json_type(NEW.`memory_ui_schema_json`, '$.recordViews') IS NOT 'array'
		OR json_array_length(NEW.`memory_ui_schema_json`, '$.recordViews') > 12
		OR json_type(NEW.`memory_ui_schema_json`, '$.actions') IS NOT 'array'
		OR json_array_length(NEW.`memory_ui_schema_json`, '$.actions') > 8
		OR EXISTS (
			WITH RECURSIVE
			tree(id, parent) AS (
				SELECT id, parent FROM json_tree(NEW.`memory_ui_schema_json`)
			),
			depth(id, level) AS (
				SELECT id, 0 FROM tree WHERE parent IS NULL
				UNION ALL
				SELECT tree.id, depth.level + 1 FROM tree JOIN depth ON tree.parent = depth.id
			)
			SELECT 1 FROM depth WHERE level > 32
		)
		OR EXISTS (
			SELECT 1 FROM json_each(NEW.`memory_ui_schema_json`, '$.recordViews') AS view
			WHERE view.type IS NOT 'object'
			OR json_type(view.value, '$.id') IS NOT 'text'
			OR length(trim(json_extract(view.value, '$.id'))) NOT BETWEEN 1 AND 80
			OR json_extract(view.value, '$.id') GLOB '*[^A-Za-z0-9._-]*'
			OR json_type(view.value, '$.title') IS NOT 'text'
			OR length(trim(json_extract(view.value, '$.title'))) NOT BETWEEN 1 AND 120
			OR json_type(view.value, '$.columns') IS NOT 'array'
			OR json_array_length(view.value, '$.columns') NOT BETWEEN 1 AND 16
			OR (json_type(view.value, '$.editFields') IS NOT NULL AND json_type(view.value, '$.editFields') IS NOT 'array')
			OR json_array_length(view.value, '$.editFields') > 16
			OR (json_type(view.value, '$.description') IS NOT NULL AND (
				json_type(view.value, '$.description') <> 'text'
				OR length(json_extract(view.value, '$.description')) > 500
			))
			OR (json_type(view.value, '$.editLabel') IS NOT NULL AND (
				json_type(view.value, '$.editLabel') <> 'text'
				OR length(json_extract(view.value, '$.editLabel')) > 120
			))
			OR (json_type(view.value, '$.selector') IS NOT NULL AND json_type(view.value, '$.selector') <> 'object')
			OR EXISTS (
				SELECT 1 FROM json_each(CASE WHEN json_type(view.value, '$.selector') = 'object'
					THEN json_extract(view.value, '$.selector') ELSE '{}' END) AS member
				WHERE member.key NOT IN ('namespace','recordType')
			)
			OR EXISTS (
				SELECT 1 FROM json_each(CASE WHEN json_type(view.value, '$.selector') = 'object'
					THEN json_extract(view.value, '$.selector') ELSE '{}' END) AS member
				WHERE member.type <> 'text' OR length(trim(member.value)) NOT BETWEEN 1 AND 120
			)
		)
		OR EXISTS (
			SELECT 1
			FROM json_each(NEW.`memory_ui_schema_json`, '$.recordViews') AS view,
				json_each(CASE WHEN json_type(view.value, '$.columns') = 'array'
					THEN json_extract(view.value, '$.columns') ELSE '[]' END) AS column
			WHERE column.type <> 'object'
				OR EXISTS (SELECT 1 FROM json_each(CASE WHEN column.type = 'object' THEN column.value ELSE '{}' END)
					WHERE key NOT IN ('id','label','path','format'))
				OR json_type(column.value, '$.id') IS NOT 'text'
				OR length(trim(json_extract(column.value, '$.id'))) NOT BETWEEN 1 AND 80
				OR json_extract(column.value, '$.id') GLOB '*[^A-Za-z0-9._-]*'
				OR json_type(column.value, '$.label') IS NOT 'text'
				OR length(trim(json_extract(column.value, '$.label'))) NOT BETWEEN 1 AND 120
				OR (json_type(column.value, '$.format') IS NOT NULL AND (
					json_type(column.value, '$.format') <> 'text'
					OR json_extract(column.value, '$.format') NOT IN ('text','number','date','datetime','json')
				))
		)
		OR EXISTS (
			WITH fields(value) AS (
				SELECT field.value
				FROM json_each(NEW.`memory_ui_schema_json`, '$.recordViews') AS view,
					json_each(CASE WHEN json_type(view.value, '$.editFields') = 'array'
						THEN json_extract(view.value, '$.editFields') ELSE '[]' END) AS field
				UNION ALL
				SELECT field.value
				FROM json_each(NEW.`memory_ui_schema_json`, '$.actions') AS action,
					json_each(CASE WHEN json_type(action.value, '$.fields') = 'array'
						THEN json_extract(action.value, '$.fields') ELSE '[]' END) AS field
			)
			SELECT 1 FROM fields
			WHERE json_type(value) IS NOT 'object'
				OR EXISTS (SELECT 1 FROM json_each(CASE WHEN json_type(value) = 'object' THEN value ELSE '{}' END)
					WHERE key NOT IN ('id','label','path','control','required','placeholder','min','max','step','options'))
				OR json_type(value, '$.id') IS NOT 'text'
				OR length(trim(json_extract(value, '$.id'))) NOT BETWEEN 1 AND 80
				OR json_extract(value, '$.id') GLOB '*[^A-Za-z0-9._-]*'
				OR json_type(value, '$.label') IS NOT 'text'
				OR length(trim(json_extract(value, '$.label'))) NOT BETWEEN 1 AND 120
				OR json_type(value, '$.path') IS NOT 'text'
				OR json_type(value, '$.control') IS NOT 'text'
				OR json_extract(value, '$.control') NOT IN ('text','number','date','datetime-local','select','textarea')
				OR (json_type(value, '$.required') IS NOT NULL AND json_type(value, '$.required') NOT IN ('true','false'))
				OR (json_type(value, '$.placeholder') IS NOT NULL AND (
					json_type(value, '$.placeholder') <> 'text' OR length(json_extract(value, '$.placeholder')) > 240
				))
				OR (json_type(value, '$.min') IS NOT NULL AND json_type(value, '$.min') NOT IN ('integer','real'))
				OR (json_type(value, '$.max') IS NOT NULL AND json_type(value, '$.max') NOT IN ('integer','real'))
				OR (json_type(value, '$.step') IS NOT NULL AND (
					json_type(value, '$.step') NOT IN ('integer','real') OR json_extract(value, '$.step') <= 0
				))
				OR (json_type(value, '$.min') IN ('integer','real') AND json_type(value, '$.max') IN ('integer','real')
					AND json_extract(value, '$.min') > json_extract(value, '$.max'))
				OR (json_type(value, '$.options') IS NOT NULL AND (
					json_type(value, '$.options') <> 'array' OR json_array_length(value, '$.options') > 30
				))
				OR (json_extract(value, '$.control') = 'select' AND (
					json_type(value, '$.options') IS NOT 'array' OR json_array_length(value, '$.options') < 1
				))
		)
		OR EXISTS (
			WITH fields(value) AS (
				SELECT field.value
				FROM json_each(NEW.`memory_ui_schema_json`, '$.recordViews') AS view,
					json_each(CASE WHEN json_type(view.value, '$.editFields') = 'array'
						THEN json_extract(view.value, '$.editFields') ELSE '[]' END) AS field
				UNION ALL
				SELECT field.value
				FROM json_each(NEW.`memory_ui_schema_json`, '$.actions') AS action,
					json_each(CASE WHEN json_type(action.value, '$.fields') = 'array'
						THEN json_extract(action.value, '$.fields') ELSE '[]' END) AS field
			)
			SELECT 1
			FROM fields,
				json_each(CASE WHEN json_type(fields.value, '$.options') = 'array'
					THEN json_extract(fields.value, '$.options') ELSE '[]' END) AS option
			WHERE option.type <> 'object'
				OR EXISTS (SELECT 1 FROM json_each(CASE WHEN option.type = 'object' THEN option.value ELSE '{}' END)
					WHERE key NOT IN ('label','value'))
				OR json_type(option.value, '$.label') <> 'text'
				OR length(trim(json_extract(option.value, '$.label'))) NOT BETWEEN 1 AND 120
				OR json_type(option.value, '$.value') IS NULL
				OR json_type(option.value, '$.value') NOT IN ('null','text','integer','real','true','false')
		)
		OR EXISTS (
			WITH pointers(path, edit_path) AS (
				SELECT json_extract(column.value, '$.path'), 0
				FROM json_each(NEW.`memory_ui_schema_json`, '$.recordViews') AS view,
					json_each(CASE WHEN json_type(view.value, '$.columns') = 'array'
						THEN json_extract(view.value, '$.columns') ELSE '[]' END) AS column
				UNION ALL
				SELECT json_extract(field.value, '$.path'), 1
				FROM json_each(NEW.`memory_ui_schema_json`, '$.recordViews') AS view,
					json_each(CASE WHEN json_type(view.value, '$.editFields') = 'array'
						THEN json_extract(view.value, '$.editFields') ELSE '[]' END) AS field
				UNION ALL
				SELECT json_extract(field.value, '$.path'), 0
				FROM json_each(NEW.`memory_ui_schema_json`, '$.actions') AS action,
					json_each(CASE WHEN json_type(action.value, '$.fields') = 'array'
						THEN json_extract(action.value, '$.fields') ELSE '[]' END) AS field
			)
			SELECT 1 FROM pointers
			WHERE typeof(path) <> 'text'
				OR length(path) NOT BETWEEN 2 AND 500
				OR substr(path, 1, 1) <> '/'
				OR substr(path, -1, 1) = '/'
				OR instr(path, '//') > 0
				OR length(path) - length(replace(path, '/', '')) NOT BETWEEN 1 AND 10
				OR instr(replace(replace(path, '~0', ''), '~1', ''), '~') > 0
				OR instr(path || '/', '/__proto__/') > 0
				OR instr(path || '/', '/prototype/') > 0
				OR instr(path || '/', '/constructor/') > 0
				OR (edit_path = 1 AND (substr(path, 1, 7) <> '/value/' OR length(path) <= 7))
		)
		OR EXISTS (
			SELECT 1 FROM json_each(NEW.`memory_ui_schema_json`, '$.actions') AS action
			WHERE action.type IS NOT 'object'
				OR json_type(action.value, '$.id') IS NOT 'text'
				OR length(trim(json_extract(action.value, '$.id'))) NOT BETWEEN 1 AND 80
				OR json_extract(action.value, '$.id') GLOB '*[^A-Za-z0-9._-]*'
				OR json_type(action.value, '$.title') IS NOT 'text'
				OR length(trim(json_extract(action.value, '$.title'))) NOT BETWEEN 1 AND 120
				OR json_type(action.value, '$.submitLabel') IS NOT 'text'
				OR length(trim(json_extract(action.value, '$.submitLabel'))) NOT BETWEEN 1 AND 120
				OR json_type(action.value, '$.inputSchema') IS NOT 'object'
				OR json_type(action.value, '$.fields') IS NOT 'array'
				OR json_array_length(action.value, '$.fields') NOT BETWEEN 1 AND 16
				OR (json_type(action.value, '$.description') IS NOT NULL AND (
					json_type(action.value, '$.description') <> 'text' OR length(json_extract(action.value, '$.description')) > 500
				))
				OR (json_type(action.value, '$.mappingId') IS NOT NULL AND (
					json_type(action.value, '$.mappingId') <> 'text'
					OR length(json_extract(action.value, '$.mappingId')) NOT BETWEEN 1 AND 80
					OR json_extract(action.value, '$.mappingId') GLOB '*[^A-Za-z0-9._-]*'
				))
		)
		OR EXISTS (
			WITH RECURSIVE
			jt(action_index, id, parent, key, type, value) AS (
				SELECT action.key, tree.id, tree.parent, tree.key, tree.type, tree.value
				FROM json_each(NEW.`memory_ui_schema_json`, '$.actions') AS action,
					json_tree(json_extract(action.value, '$.inputSchema')) AS tree
			),
			edges(action_index, parent_id, child_id) AS (
				SELECT action_index, parent, id FROM jt
				WHERE key IN ('additionalProperties','items','not','if','then','else') AND type = 'object'
				UNION ALL
				SELECT container.action_index, container.parent, child.id
				FROM jt AS container JOIN jt AS child
					ON child.action_index = container.action_index AND child.parent = container.id
				WHERE container.key IN ('properties','patternProperties','$defs','definitions')
					AND container.type = 'object' AND child.type = 'object'
				UNION ALL
				SELECT container.action_index, container.parent, child.id
				FROM jt AS container JOIN jt AS child
					ON child.action_index = container.action_index AND child.parent = container.id
				WHERE container.key IN ('allOf','anyOf','oneOf')
					AND container.type = 'array' AND child.type = 'object'
			),
			schema_nodes(action_index, id, depth) AS (
				SELECT action_index, id, 0 FROM jt WHERE parent IS NULL AND type = 'object'
				UNION
				SELECT edge.action_index, edge.child_id, schema_nodes.depth + 1
				FROM schema_nodes JOIN edges AS edge
					ON edge.action_index = schema_nodes.action_index AND edge.parent_id = schema_nodes.id
				WHERE schema_nodes.depth < 33
			)
			SELECT 1
			FROM schema_nodes JOIN jt AS member
				ON member.action_index = schema_nodes.action_index AND member.parent = schema_nodes.id
			WHERE member.key NOT IN (
				'$id','$schema','$ref','$defs','definitions','title','description','type','enum','const',
				'properties','patternProperties','required','additionalProperties','items','minItems','maxItems',
				'uniqueItems','minLength','maxLength','pattern','minimum','maximum','exclusiveMinimum',
				'exclusiveMaximum','multipleOf','allOf','anyOf','oneOf','not','if','then','else'
			)
		)
		OR EXISTS (
			WITH RECURSIVE
			jt(action_index, id, parent, key, type, value) AS (
				SELECT action.key, tree.id, tree.parent, tree.key, tree.type, tree.value
				FROM json_each(NEW.`memory_ui_schema_json`, '$.actions') AS action,
					json_tree(json_extract(action.value, '$.inputSchema')) AS tree
			),
			edges(action_index, parent_id, child_id) AS (
				SELECT action_index, parent, id FROM jt
				WHERE key IN ('additionalProperties','items','not','if','then','else') AND type = 'object'
				UNION ALL
				SELECT c.action_index, c.parent, child.id FROM jt AS c JOIN jt AS child
					ON child.action_index = c.action_index AND child.parent = c.id
				WHERE c.key IN ('properties','patternProperties','$defs','definitions') AND c.type = 'object' AND child.type = 'object'
				UNION ALL
				SELECT c.action_index, c.parent, child.id FROM jt AS c JOIN jt AS child
					ON child.action_index = c.action_index AND child.parent = c.id
				WHERE c.key IN ('allOf','anyOf','oneOf') AND c.type = 'array' AND child.type = 'object'
			),
			schema_nodes(action_index, id, depth) AS (
				SELECT action_index, id, 0 FROM jt WHERE parent IS NULL AND type = 'object'
				UNION
				SELECT edge.action_index, edge.child_id, schema_nodes.depth + 1
				FROM schema_nodes JOIN edges AS edge
					ON edge.action_index = schema_nodes.action_index AND edge.parent_id = schema_nodes.id
				WHERE schema_nodes.depth < 33
			)
			SELECT 1
			FROM schema_nodes JOIN jt AS member
				ON member.action_index = schema_nodes.action_index AND member.parent = schema_nodes.id
			WHERE (member.key = '$schema' AND (member.type <> 'text' OR member.value <> 'https://json-schema.org/draft/2020-12/schema'))
				OR (member.key = '$ref' AND (member.type <> 'text' OR (member.value <> '#' AND substr(member.value, 1, 2) <> '#/')))
				OR (member.key = 'type' AND member.type NOT IN ('text','array'))
				OR (member.key = 'type' AND member.type = 'text'
					AND member.value NOT IN ('null','boolean','object','array','number','integer','string'))
				OR (member.key = 'type' AND member.type = 'array' AND EXISTS (
					SELECT 1 FROM jt AS item WHERE item.action_index = member.action_index AND item.parent = member.id
						AND (item.type <> 'text' OR item.value NOT IN ('null','boolean','object','array','number','integer','string'))
				))
				OR (member.key IN ('properties','patternProperties','$defs','definitions') AND member.type <> 'object')
				OR (member.key IN ('properties','patternProperties','$defs','definitions') AND (
					SELECT count(*) FROM jt AS child WHERE child.action_index = member.action_index AND child.parent = member.id
				) > 200)
				OR (member.key IN ('properties','$defs','definitions') AND EXISTS (
					SELECT 1 FROM jt AS child WHERE child.action_index = member.action_index AND child.parent = member.id
						AND (child.type <> 'object' OR child.key IN ('__proto__','prototype','constructor'))
				))
				OR (member.key = 'required' AND (member.type <> 'array' OR EXISTS (
					SELECT 1 FROM jt AS item WHERE item.action_index = member.action_index AND item.parent = member.id AND item.type <> 'text'
				)))
				OR (member.key IN ('allOf','anyOf','oneOf') AND (member.type <> 'array' OR (
					SELECT count(*) FROM jt AS child WHERE child.action_index = member.action_index AND child.parent = member.id
				) > 50 OR EXISTS (
					SELECT 1 FROM jt AS child WHERE child.action_index = member.action_index AND child.parent = member.id AND child.type <> 'object'
				)))
				OR (member.key IN ('items','not','if','then','else') AND member.type <> 'object')
				OR (member.key = 'additionalProperties' AND member.type NOT IN ('object','true','false'))
				OR (member.key IN ('minItems','maxItems','minLength','maxLength') AND (member.type <> 'integer' OR member.value < 0))
				OR (member.key = 'uniqueItems' AND member.type NOT IN ('true','false'))
				OR (member.key IN ('minimum','maximum','exclusiveMinimum','exclusiveMaximum','multipleOf')
					AND member.type NOT IN ('integer','real'))
				OR (member.key = 'multipleOf' AND member.value <= 0)
				OR (member.key = 'pattern' AND (member.type <> 'text' OR length(member.value) > 256))
		)
		OR EXISTS (
			WITH RECURSIVE
			jt(action_index, id, parent, key, type, value) AS (
				SELECT action.key, tree.id, tree.parent, tree.key, tree.type, tree.value
				FROM json_each(NEW.`memory_ui_schema_json`, '$.actions') AS action,
					json_tree(json_extract(action.value, '$.inputSchema')) AS tree
			),
			refs(action_index, schema_id, ref_member_id, ref) AS (
				SELECT action_index, parent, id, value FROM jt WHERE key = '$ref' AND type = 'text'
			),
			ref_walk(action_index, ref_member_id, ref, rest, target_id, steps) AS (
				SELECT refs.action_index, refs.ref_member_id, refs.ref,
					CASE WHEN refs.ref = '#' THEN '' ELSE substr(refs.ref, 3) END,
					root.id, 0
				FROM refs JOIN jt AS root ON root.action_index = refs.action_index
					AND root.parent IS NULL AND root.type = 'object'
				UNION ALL
				SELECT ref_walk.action_index, ref_walk.ref_member_id, ref_walk.ref,
					CASE WHEN instr(ref_walk.rest, '/') = 0 THEN ''
						ELSE substr(ref_walk.rest, instr(ref_walk.rest, '/') + 1) END,
					child.id, ref_walk.steps + 1
				FROM ref_walk JOIN jt AS child
					ON child.action_index = ref_walk.action_index
					AND child.parent = ref_walk.target_id
					AND CAST(child.key AS TEXT) = replace(replace(
						CASE WHEN instr(ref_walk.rest, '/') = 0 THEN ref_walk.rest
							ELSE substr(ref_walk.rest, 1, instr(ref_walk.rest, '/') - 1) END,
						'~1', '/'), '~0', '~')
				WHERE ref_walk.rest <> '' AND ref_walk.steps < 32
			)
			SELECT 1 FROM refs
			WHERE NOT EXISTS (
				SELECT 1 FROM ref_walk JOIN jt AS target
					ON target.action_index = ref_walk.action_index AND target.id = ref_walk.target_id
				WHERE ref_walk.action_index = refs.action_index
					AND ref_walk.ref_member_id = refs.ref_member_id
					AND ref_walk.rest = '' AND target.type = 'object'
					AND (refs.ref = '#' OR ref_walk.steps > 0)
			)
		)
		OR EXISTS (
			WITH RECURSIVE
			jt(action_index, id, parent, key, type, value) AS (
				SELECT action.key, tree.id, tree.parent, tree.key, tree.type, tree.value
				FROM json_each(NEW.`memory_ui_schema_json`, '$.actions') AS action,
					json_tree(json_extract(action.value, '$.inputSchema')) AS tree
			),
			refs(action_index, schema_id, ref_member_id, ref) AS (
				SELECT action_index, parent, id, value FROM jt WHERE key = '$ref' AND type = 'text'
			),
			ref_walk(action_index, ref_member_id, rest, target_id, steps) AS (
				SELECT refs.action_index, refs.ref_member_id,
					CASE WHEN refs.ref = '#' THEN '' ELSE substr(refs.ref, 3) END,
					root.id, 0
				FROM refs JOIN jt AS root ON root.action_index = refs.action_index
					AND root.parent IS NULL AND root.type = 'object'
				UNION ALL
				SELECT ref_walk.action_index, ref_walk.ref_member_id,
					CASE WHEN instr(ref_walk.rest, '/') = 0 THEN ''
						ELSE substr(ref_walk.rest, instr(ref_walk.rest, '/') + 1) END,
					child.id, ref_walk.steps + 1
				FROM ref_walk JOIN jt AS child
					ON child.action_index = ref_walk.action_index
					AND child.parent = ref_walk.target_id
					AND CAST(child.key AS TEXT) = replace(replace(
						CASE WHEN instr(ref_walk.rest, '/') = 0 THEN ref_walk.rest
							ELSE substr(ref_walk.rest, 1, instr(ref_walk.rest, '/') - 1) END,
						'~1', '/'), '~0', '~')
				WHERE ref_walk.rest <> '' AND ref_walk.steps < 32
			),
			ref_edges(action_index, parent_id, child_id) AS (
				SELECT refs.action_index, refs.schema_id, ref_walk.target_id
				FROM refs JOIN ref_walk ON ref_walk.action_index = refs.action_index
					AND ref_walk.ref_member_id = refs.ref_member_id AND ref_walk.rest = ''
				JOIN jt AS target ON target.action_index = ref_walk.action_index
					AND target.id = ref_walk.target_id AND target.type = 'object'
				WHERE refs.ref = '#' OR ref_walk.steps > 0
			),
			composition_edges(action_index, parent_id, child_id) AS (
				SELECT c.action_index, c.parent, child.id FROM jt AS c JOIN jt AS child
					ON child.action_index = c.action_index AND child.parent = c.id
				WHERE c.key IN ('allOf','anyOf','oneOf') AND c.type = 'array' AND child.type = 'object'
			),
			traversal_edges(action_index, parent_id, child_id) AS (
				SELECT action_index, parent_id, child_id FROM composition_edges
				UNION SELECT action_index, parent_id, child_id FROM ref_edges
			),
			closure(action_index, parent_id, variant_id) AS (
				SELECT action_index, id, id FROM jt WHERE type = 'object'
				UNION
				SELECT closure.action_index, closure.parent_id, edge.child_id
				FROM closure JOIN traversal_edges AS edge
					ON edge.action_index = closure.action_index AND edge.parent_id = closure.variant_id
			),
			property_edges(action_index, parent_id, property_name, child_id) AS (
				SELECT container.action_index, container.parent, child.key, child.id
				FROM jt AS container JOIN jt AS child
					ON child.action_index = container.action_index AND child.parent = container.id
				WHERE container.key = 'properties' AND container.type = 'object' AND child.type = 'object'
			),
			fields(action_index, field_index, path) AS (
				SELECT action.key, field.key, json_extract(field.value, '$.path')
				FROM json_each(NEW.`memory_ui_schema_json`, '$.actions') AS action,
					json_each(CASE WHEN json_type(action.value, '$.fields') = 'array'
						THEN json_extract(action.value, '$.fields') ELSE '[]' END) AS field
			),
			walk(action_index, field_index, rest, schema_id, steps) AS (
				SELECT fields.action_index, fields.field_index, substr(fields.path, 2), root.id, 0
				FROM fields JOIN jt AS root ON root.action_index = fields.action_index AND root.parent IS NULL
				UNION ALL
				SELECT walk.action_index, walk.field_index,
					CASE WHEN instr(walk.rest, '/') = 0 THEN '' ELSE substr(walk.rest, instr(walk.rest, '/') + 1) END,
					property.child_id, walk.steps + 1
				FROM walk
				JOIN closure ON closure.action_index = walk.action_index AND closure.parent_id = walk.schema_id
				JOIN property_edges AS property ON property.action_index = walk.action_index
					AND property.parent_id = closure.variant_id
					AND property.property_name = replace(replace(
						CASE WHEN instr(walk.rest, '/') = 0 THEN walk.rest ELSE substr(walk.rest, 1, instr(walk.rest, '/') - 1) END,
						'~1', '/'), '~0', '~')
				WHERE walk.rest <> '' AND walk.steps < 10
			)
			SELECT 1 FROM fields
			WHERE NOT EXISTS (
				SELECT 1 FROM walk WHERE walk.action_index = fields.action_index
					AND walk.field_index = fields.field_index AND walk.rest = '' AND walk.steps > 0
			)
		)
		OR EXISTS (
			WITH root_ids(kind, item_index, id) AS (
				SELECT 'view', view.key, json_extract(view.value, '$.id')
				FROM json_each(NEW.`memory_ui_schema_json`, '$.recordViews') AS view
				UNION ALL
				SELECT 'action', action.key, json_extract(action.value, '$.id')
				FROM json_each(NEW.`memory_ui_schema_json`, '$.actions') AS action
			)
			SELECT 1 FROM root_ids GROUP BY id HAVING count(*) > 1
		)
		OR EXISTS (
			WITH local_ids(view_index, id) AS (
				SELECT view.key, json_extract(column.value, '$.id')
				FROM json_each(NEW.`memory_ui_schema_json`, '$.recordViews') AS view,
					json_each(CASE WHEN json_type(view.value, '$.columns') = 'array'
						THEN json_extract(view.value, '$.columns') ELSE '[]' END) AS column
				UNION ALL
				SELECT view.key, json_extract(field.value, '$.id')
				FROM json_each(NEW.`memory_ui_schema_json`, '$.recordViews') AS view,
					json_each(CASE WHEN json_type(view.value, '$.editFields') = 'array'
						THEN json_extract(view.value, '$.editFields') ELSE '[]' END) AS field
			)
			SELECT 1 FROM local_ids GROUP BY view_index, id HAVING count(*) > 1
		)
	END
BEGIN
	SELECT RAISE(ABORT, 'domain definition memory UI schema violates contract v3');
END;
