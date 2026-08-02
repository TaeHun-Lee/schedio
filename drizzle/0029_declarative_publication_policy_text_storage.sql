-- Forward-only companion to 0028. SQLite permits a BLOB bound parameter to
-- retain its storage class in a TEXT-affinity column, and JSON1 accepts some
-- JSON-looking BLOB values. This newest current-row guard runs before the
-- earlier JSON/text-shape guards and requires the canonical storage class.
-- Historical rows and the existing immutable UPDATE triggers are unchanged.
CREATE TRIGGER `domain_definition_publication_policy_text_storage_insert`
BEFORE INSERT ON `domain_definition_versions`
WHEN NEW.`declarative_publication_policy_json` IS NOT NULL
  AND typeof(NEW.`declarative_publication_policy_json`) <> 'text'
BEGIN
  SELECT RAISE(ABORT, 'DECLARATIVE_PUBLICATION_POLICY_TEXT_STORAGE_INVALID');
END;
