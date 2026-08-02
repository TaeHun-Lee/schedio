-- Keep action JSON Schema refs, traversal and the portable pattern subset in
-- parity with lib/memoryKernel.ts. Historical NULL contracts remain readable;
-- the immutable UPDATE guards from 0014/0015 remain authoritative.
CREATE TRIGGER `domain_definition_memory_ui_contract_v4`
BEFORE INSERT ON `domain_definition_versions`
WHEN NEW.`memory_ui_schema_json` IS NOT NULL
	AND json_valid(NEW.`memory_ui_schema_json`) = 1
	AND (
		EXISTS (
			WITH RECURSIVE
			jt(action_index, id, parent, key, type, value) AS (
				SELECT action.key, tree.id, tree.parent, tree.key, tree.type, tree.value
				FROM json_each(NEW.`memory_ui_schema_json`, '$.actions') AS action,
					json_tree(json_extract(action.value, '$.inputSchema')) AS tree
			),
			refs(action_index, schema_id, ref_member_id, ref) AS (
				SELECT action_index, parent, id, CAST(value AS TEXT)
				FROM jt WHERE key = '$ref' AND type = 'text'
			),
			tokens(action_index, ref_member_id, rest, token, steps) AS (
				SELECT action_index, ref_member_id,
					CASE WHEN instr(substr(ref, 3), '/') = 0 THEN ''
						ELSE substr(substr(ref, 3), instr(substr(ref, 3), '/') + 1) END,
					CASE WHEN instr(substr(ref, 3), '/') = 0 THEN substr(ref, 3)
						ELSE substr(substr(ref, 3), 1, instr(substr(ref, 3), '/') - 1) END,
					1
				FROM refs WHERE ref <> '#' AND substr(ref, 1, 2) = '#/'
				UNION ALL
				SELECT action_index, ref_member_id,
					CASE WHEN instr(rest, '/') = 0 THEN ''
						ELSE substr(rest, instr(rest, '/') + 1) END,
					CASE WHEN instr(rest, '/') = 0 THEN rest
						ELSE substr(rest, 1, instr(rest, '/') - 1) END,
					steps + 1
				FROM tokens WHERE rest <> '' AND steps < 33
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
			WHERE (ref <> '#' AND substr(ref, 1, 2) <> '#/')
				OR instr(replace(replace(ref, '~0', ''), '~1', ''), '~') > 0
				OR length(ref) - length(replace(ref, '/', '')) > 32
				OR EXISTS (
					SELECT 1 FROM tokens
					WHERE tokens.action_index = refs.action_index
						AND tokens.ref_member_id = refs.ref_member_id
						AND replace(replace(tokens.token, '~1', '/'), '~0', '~')
							IN ('__proto__','prototype','constructor')
				)
				OR NOT EXISTS (
					SELECT 1 FROM ref_walk JOIN jt AS target
						ON target.action_index = ref_walk.action_index
						AND target.id = ref_walk.target_id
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
				SELECT action_index, parent, id, CAST(value AS TEXT)
				FROM jt WHERE key = '$ref' AND type = 'text'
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
			containment_edges(action_index, parent_id, child_id) AS (
				SELECT action_index, parent, id FROM jt
				WHERE key IN ('additionalProperties','items','not','if','then','else') AND type = 'object'
				UNION
				SELECT container.action_index, container.parent, child.id
				FROM jt AS container JOIN jt AS child
					ON child.action_index = container.action_index AND child.parent = container.id
				WHERE container.key IN ('properties','patternProperties','$defs','definitions')
					AND container.type = 'object' AND child.type = 'object'
				UNION
				SELECT container.action_index, container.parent, child.id
				FROM jt AS container JOIN jt AS child
					ON child.action_index = container.action_index AND child.parent = container.id
				WHERE container.key IN ('allOf','anyOf','oneOf')
					AND container.type = 'array' AND child.type = 'object'
			),
			edges(action_index, parent_id, child_id) AS (
				SELECT action_index, parent_id, child_id FROM containment_edges
				UNION SELECT action_index, parent_id, child_id FROM ref_edges
			),
			reach(action_index, start_id, current_id) AS (
				SELECT action_index, parent_id, child_id FROM edges
				UNION
				SELECT reach.action_index, reach.start_id, edges.child_id
				FROM reach JOIN edges ON edges.action_index = reach.action_index
					AND edges.parent_id = reach.current_id
			)
			SELECT 1 FROM reach WHERE start_id = current_id
		)
		OR EXISTS (
			WITH RECURSIVE
			jt(action_index, id, parent, key, type, value) AS (
				SELECT action.key, tree.id, tree.parent, tree.key, tree.type, tree.value
				FROM json_each(NEW.`memory_ui_schema_json`, '$.actions') AS action,
					json_tree(json_extract(action.value, '$.inputSchema')) AS tree
			),
			patterns(action_index, pattern_id, pattern) AS (
				SELECT action_index, id, CAST(value AS TEXT) FROM jt
				WHERE key = 'pattern' AND type = 'text'
				UNION ALL
				SELECT container.action_index, child.id, CAST(child.key AS TEXT)
				FROM jt AS container JOIN jt AS child
					ON child.action_index = container.action_index AND child.parent = container.id
				WHERE container.key = 'patternProperties' AND container.type = 'object'
			),
			scan(action_index, pattern_id, pattern, pos, can_quantify, invalid) AS (
				SELECT action_index, pattern_id, pattern, 1, 0, 0 FROM patterns
				UNION ALL
				SELECT action_index, pattern_id, pattern,
					CASE
						WHEN substr(pattern, pos, 1) = '[' AND instr(substr(pattern, pos + 1), ']') > 0
							THEN pos + instr(substr(pattern, pos + 1), ']') + 1
						WHEN substr(pattern, pos, 1) = '{' AND instr(substr(pattern, pos + 1), '}') > 0
							THEN pos + instr(substr(pattern, pos + 1), '}') + 1
						ELSE pos + 1
					END,
					CASE
						WHEN substr(pattern, pos, 1) = '[' THEN 1
						WHEN instr('*+?{}^$', substr(pattern, pos, 1)) > 0 THEN 0
						ELSE 1
					END,
					invalid OR CASE
						WHEN substr(pattern, pos, 1) = '^' AND pos <> 1 THEN 1
						WHEN substr(pattern, pos, 1) = '$' AND pos <> length(pattern) THEN 1
						WHEN substr(pattern, pos, 1) = '[' AND instr(substr(pattern, pos + 1), ']') = 0 THEN 1
						WHEN substr(pattern, pos, 1) = '[' AND (
							length(CASE WHEN substr(pattern, pos + 1, 1) = '^'
								THEN substr(pattern, pos + 2, instr(substr(pattern, pos + 1), ']') - 2)
								ELSE substr(pattern, pos + 1, instr(substr(pattern, pos + 1), ']') - 1) END) = 0
							OR instr(substr(pattern, pos + 1, instr(substr(pattern, pos + 1), ']') - 1), '[') > 0
						) THEN 1
						WHEN substr(pattern, pos, 1) = ']' OR substr(pattern, pos, 1) = '}' THEN 1
						WHEN instr('*+?', substr(pattern, pos, 1)) > 0 AND can_quantify = 0 THEN 1
						WHEN substr(pattern, pos, 1) = '{' AND (
							can_quantify = 0 OR instr(substr(pattern, pos + 1), '}') = 0
							OR length(substr(pattern, pos + 1, instr(substr(pattern, pos + 1), '}') - 1)) NOT BETWEEN 1 AND 4
							OR substr(pattern, pos + 1, instr(substr(pattern, pos + 1), '}') - 1) GLOB '*[^0-9]*'
							OR (length(substr(pattern, pos + 1, instr(substr(pattern, pos + 1), '}') - 1)) > 1
								AND substr(pattern, pos + 1, 1) = '0')
						) THEN 1
						ELSE 0
					END
				FROM scan WHERE pos <= length(pattern)
			),
			classes(action_index, pattern_id, body) AS (
				SELECT action_index, pattern_id,
					CASE WHEN substr(pattern, pos + 1, 1) = '^'
						THEN substr(pattern, pos + 2, instr(substr(pattern, pos + 1), ']') - 2)
						ELSE substr(pattern, pos + 1, instr(substr(pattern, pos + 1), ']') - 1) END
				FROM scan
				WHERE pos <= length(pattern) AND substr(pattern, pos, 1) = '['
					AND instr(substr(pattern, pos + 1), ']') > 0
			),
			class_chars(action_index, pattern_id, body, pos) AS (
				SELECT action_index, pattern_id, body, 1 FROM classes
				UNION ALL
				SELECT action_index, pattern_id, body, pos + 1 FROM class_chars WHERE pos < length(body)
			)
			SELECT 1 FROM patterns
			WHERE length(pattern) > 256
				OR instr(pattern, char(92)) > 0
				OR instr(pattern, '(') > 0 OR instr(pattern, ')') > 0 OR instr(pattern, '|') > 0
				OR instr(pattern, '.*.*') > 0 OR instr(pattern, '.*.+') > 0
				OR instr(pattern, '.+.*') > 0 OR instr(pattern, '.+.+') > 0
				OR NOT EXISTS (
					SELECT 1 FROM scan WHERE scan.action_index = patterns.action_index
						AND scan.pattern_id = patterns.pattern_id
						AND scan.pos = length(patterns.pattern) + 1 AND scan.invalid = 0
				)
				OR EXISTS (
					SELECT 1 FROM class_chars
					WHERE class_chars.action_index = patterns.action_index
						AND class_chars.pattern_id = patterns.pattern_id
						AND substr(body, pos, 1) = '-' AND pos > 1 AND pos < length(body)
						AND NOT (
							(
								substr(body, pos - 1, 1) GLOB '[0-9]'
								AND substr(body, pos + 1, 1) GLOB '[0-9]'
								AND substr(body, pos - 1, 1) COLLATE BINARY <= substr(body, pos + 1, 1)
							) OR (
								substr(body, pos - 1, 1) GLOB '[A-Z]'
								AND substr(body, pos + 1, 1) GLOB '[A-Z]'
								AND substr(body, pos - 1, 1) COLLATE BINARY <= substr(body, pos + 1, 1)
							) OR (
								substr(body, pos - 1, 1) GLOB '[a-z]'
								AND substr(body, pos + 1, 1) GLOB '[a-z]'
								AND substr(body, pos - 1, 1) COLLATE BINARY <= substr(body, pos + 1, 1)
							)
						)
				)
		)
	)
BEGIN
	SELECT RAISE(ABORT, 'domain definition memory UI schema violates contract v4');
END;
