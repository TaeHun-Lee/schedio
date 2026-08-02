-- Forward-only companion to 0026. SQLite text functions stop at U+0000 and
-- count characters rather than UTF-8 bytes, so current policy inserts need a
-- byte-aware guard before the earlier shape/suffix checks can be authoritative.
-- Historical rows are not rewritten and the 0026 immutable UPDATE trigger
-- remains authoritative.
CREATE TRIGGER `domain_definition_publication_policy_persistence_parity_insert`
BEFORE INSERT ON `domain_definition_versions`
WHEN NEW.`declarative_publication_policy_json` IS NOT NULL
  AND (
    length(CAST(NEW.`declarative_publication_policy_json` AS BLOB)) > 16384
    OR instr(CAST(NEW.`declarative_publication_policy_json` AS BLOB), x'00') > 0
    OR CASE WHEN json_valid(NEW.`declarative_publication_policy_json`) = 1 THEN EXISTS (
      SELECT 1
      FROM json_tree(NEW.`declarative_publication_policy_json`) AS node
      WHERE (
        node.`type` = 'text'
        AND (
          instr(CAST(node.`value` AS BLOB), x'00') > 0
          OR instr(CAST(node.`value` AS BLOB), x'efbfbd') > 0
        )
      ) OR (
        typeof(node.`key`) = 'text'
        AND (
          instr(CAST(node.`key` AS BLOB), x'00') > 0
          OR instr(CAST(node.`key` AS BLOB), x'efbfbd') > 0
        )
      )
    ) ELSE 0 END
    OR CASE WHEN json_valid(NEW.`declarative_publication_policy_json`) = 1 THEN EXISTS (
      WITH RECURSIVE
      text_blobs(blob) AS (
        SELECT CAST(node.`value` AS BLOB)
        FROM json_tree(NEW.`declarative_publication_policy_json`) AS node
        WHERE node.`type` = 'text'
        UNION ALL
        SELECT CAST(node.`key` AS BLOB)
        FROM json_tree(NEW.`declarative_publication_policy_json`) AS node
        WHERE typeof(node.`key`) = 'text'
      ),
      byte_positions(blob, position) AS (
        SELECT blob, 1 FROM text_blobs WHERE length(blob) >= 3
        UNION ALL
        SELECT blob, position + 1
        FROM byte_positions
        WHERE position + 2 < length(blob)
      )
      SELECT 1
      FROM byte_positions
      WHERE substr(blob, position, 1) = x'ed'
        AND hex(substr(blob, position + 1, 1)) BETWEEN 'A0' AND 'BF'
        AND hex(substr(blob, position + 2, 1)) BETWEEN '80' AND 'BF'
    ) ELSE 0 END
    OR CASE WHEN json_valid(NEW.`declarative_publication_policy_json`) = 1 THEN EXISTS (
      SELECT 1
      FROM json_each(
        NEW.`declarative_publication_policy_json`,
        '$.requiredSections'
      ) AS section
      WHERE json_type(section.`value`, '$.pointer') = 'text'
        AND (
          length(CAST(json_extract(section.`value`, '$.pointer') AS BLOB)) > 1024
          OR instr(CAST(json_extract(section.`value`, '$.pointer') AS BLOB), x'00') > 0
          OR instr(CAST(json_extract(section.`value`, '$.pointer') AS BLOB), x'efbfbd') > 0
        )
    ) ELSE 0 END
    OR CASE WHEN json_valid(NEW.`declarative_publication_policy_json`) = 1 THEN EXISTS (
      WITH RECURSIVE
      pointers(pointer) AS (
        SELECT CAST(json_extract(section.`value`, '$.pointer') AS TEXT)
        FROM json_each(
          NEW.`declarative_publication_policy_json`,
          '$.requiredSections'
        ) AS section
        WHERE json_type(section.`value`, '$.pointer') = 'text'
      ),
      tokens(token, remainder) AS (
        SELECT
          CASE WHEN instr(substr(pointer, 2), '/') = 0 THEN substr(pointer, 2)
            ELSE substr(substr(pointer, 2), 1, instr(substr(pointer, 2), '/') - 1) END,
          CASE WHEN instr(substr(pointer, 2), '/') = 0 THEN NULL
            ELSE substr(substr(pointer, 2), instr(substr(pointer, 2), '/') + 1) END
        FROM pointers
        WHERE pointer <> '' AND substr(pointer, 1, 1) = '/'
        UNION ALL
        SELECT
          CASE WHEN instr(remainder, '/') = 0 THEN remainder
            ELSE substr(remainder, 1, instr(remainder, '/') - 1) END,
          CASE WHEN instr(remainder, '/') = 0 THEN NULL
            ELSE substr(remainder, instr(remainder, '/') + 1) END
        FROM tokens
        WHERE remainder IS NOT NULL
      )
      SELECT 1
      FROM tokens
      WHERE replace(replace(token, '~1', '/'), '~0', '~')
        IN ('__proto__', 'prototype', 'constructor')
    ) ELSE 0 END
  )
BEGIN
  SELECT RAISE(ABORT, 'DECLARATIVE_PUBLICATION_POLICY_PERSISTENCE_INVALID');
END;
