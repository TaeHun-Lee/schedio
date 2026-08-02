-- Close the two remaining application/D1 parity gaps without rewriting earlier
-- guards: byte-aware U+0000 rejection and exact RFC 6901 empty-token traversal.
-- Historical NULL contracts remain readable and existing UPDATE guards remain
-- authoritative.
CREATE TRIGGER `domain_definition_memory_ui_contract_v5`
BEFORE INSERT ON `domain_definition_versions`
WHEN NEW.`memory_ui_schema_json` IS NOT NULL
	AND json_valid(NEW.`memory_ui_schema_json`) = 1
	AND (
		EXISTS (
			WITH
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
			)
			SELECT 1 FROM patterns
			WHERE instr(CAST(pattern AS BLOB), x'00') > 0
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
			tokens(action_index, ref_member_id, ordinal, token, remainder) AS (
				SELECT action_index, ref_member_id, 1,
					CASE WHEN instr(substr(ref, 3), '/') = 0 THEN substr(ref, 3)
						ELSE substr(substr(ref, 3), 1, instr(substr(ref, 3), '/') - 1) END,
					CASE WHEN instr(substr(ref, 3), '/') = 0 THEN NULL
						ELSE substr(substr(ref, 3), instr(substr(ref, 3), '/') + 1) END
				FROM refs WHERE ref <> '#' AND substr(ref, 1, 2) = '#/'
				UNION ALL
				SELECT action_index, ref_member_id, ordinal + 1,
					CASE WHEN instr(remainder, '/') = 0 THEN remainder
						ELSE substr(remainder, 1, instr(remainder, '/') - 1) END,
					CASE WHEN instr(remainder, '/') = 0 THEN NULL
						ELSE substr(remainder, instr(remainder, '/') + 1) END
				FROM tokens WHERE remainder IS NOT NULL AND ordinal < 33
			),
			token_counts(action_index, ref_member_id, count) AS (
				SELECT action_index, ref_member_id, count(*) FROM tokens
				GROUP BY action_index, ref_member_id
			),
			ref_walk(action_index, ref_member_id, target_id, ordinal) AS (
				SELECT refs.action_index, refs.ref_member_id, root.id, 0
				FROM refs JOIN jt AS root ON root.action_index = refs.action_index
					AND root.parent IS NULL AND root.type = 'object'
				UNION ALL
				SELECT ref_walk.action_index, ref_walk.ref_member_id, child.id, ref_walk.ordinal + 1
				FROM ref_walk JOIN tokens
					ON tokens.action_index = ref_walk.action_index
					AND tokens.ref_member_id = ref_walk.ref_member_id
					AND tokens.ordinal = ref_walk.ordinal + 1
				JOIN jt AS child
					ON child.action_index = ref_walk.action_index
					AND child.parent = ref_walk.target_id
					AND CAST(child.key AS TEXT) = replace(replace(tokens.token, '~1', '/'), '~0', '~')
				WHERE ref_walk.ordinal < 33
			),
			exact_targets(action_index, ref_member_id, target_id) AS (
				SELECT refs.action_index, refs.ref_member_id, ref_walk.target_id
				FROM refs JOIN ref_walk
					ON ref_walk.action_index = refs.action_index
					AND ref_walk.ref_member_id = refs.ref_member_id
				JOIN jt AS target ON target.action_index = ref_walk.action_index
					AND target.id = ref_walk.target_id AND target.type = 'object'
				WHERE ref_walk.ordinal = CASE WHEN refs.ref = '#' THEN 0 ELSE COALESCE((
					SELECT token_counts.count FROM token_counts
					WHERE token_counts.action_index = refs.action_index
						AND token_counts.ref_member_id = refs.ref_member_id
				), -1) END
			)
			SELECT 1 FROM refs
			WHERE NOT EXISTS (
				SELECT 1 FROM exact_targets
				WHERE exact_targets.action_index = refs.action_index
					AND exact_targets.ref_member_id = refs.ref_member_id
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
			tokens(action_index, ref_member_id, ordinal, token, remainder) AS (
				SELECT action_index, ref_member_id, 1,
					CASE WHEN instr(substr(ref, 3), '/') = 0 THEN substr(ref, 3)
						ELSE substr(substr(ref, 3), 1, instr(substr(ref, 3), '/') - 1) END,
					CASE WHEN instr(substr(ref, 3), '/') = 0 THEN NULL
						ELSE substr(substr(ref, 3), instr(substr(ref, 3), '/') + 1) END
				FROM refs WHERE ref <> '#' AND substr(ref, 1, 2) = '#/'
				UNION ALL
				SELECT action_index, ref_member_id, ordinal + 1,
					CASE WHEN instr(remainder, '/') = 0 THEN remainder
						ELSE substr(remainder, 1, instr(remainder, '/') - 1) END,
					CASE WHEN instr(remainder, '/') = 0 THEN NULL
						ELSE substr(remainder, instr(remainder, '/') + 1) END
				FROM tokens WHERE remainder IS NOT NULL AND ordinal < 33
			),
			token_counts(action_index, ref_member_id, count) AS (
				SELECT action_index, ref_member_id, count(*) FROM tokens
				GROUP BY action_index, ref_member_id
			),
			ref_walk(action_index, ref_member_id, target_id, ordinal) AS (
				SELECT refs.action_index, refs.ref_member_id, root.id, 0
				FROM refs JOIN jt AS root ON root.action_index = refs.action_index
					AND root.parent IS NULL AND root.type = 'object'
				UNION ALL
				SELECT ref_walk.action_index, ref_walk.ref_member_id, child.id, ref_walk.ordinal + 1
				FROM ref_walk JOIN tokens
					ON tokens.action_index = ref_walk.action_index
					AND tokens.ref_member_id = ref_walk.ref_member_id
					AND tokens.ordinal = ref_walk.ordinal + 1
				JOIN jt AS child
					ON child.action_index = ref_walk.action_index
					AND child.parent = ref_walk.target_id
					AND CAST(child.key AS TEXT) = replace(replace(tokens.token, '~1', '/'), '~0', '~')
				WHERE ref_walk.ordinal < 33
			),
			ref_edges(action_index, parent_id, child_id) AS (
				SELECT refs.action_index, refs.schema_id, ref_walk.target_id
				FROM refs JOIN ref_walk
					ON ref_walk.action_index = refs.action_index
					AND ref_walk.ref_member_id = refs.ref_member_id
				JOIN jt AS target ON target.action_index = ref_walk.action_index
					AND target.id = ref_walk.target_id AND target.type = 'object'
				WHERE ref_walk.ordinal = CASE WHEN refs.ref = '#' THEN 0 ELSE COALESCE((
					SELECT token_counts.count FROM token_counts
					WHERE token_counts.action_index = refs.action_index
						AND token_counts.ref_member_id = refs.ref_member_id
				), -1) END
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
	)
BEGIN
	SELECT RAISE(ABORT, 'domain definition memory UI schema violates contract v5');
END;
