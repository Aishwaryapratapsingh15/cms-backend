-- Strip stray leading/trailing commas/semicolons from tag names ("AI Agents,"),
-- then merge any tags that now collide case-insensitively (oldest row wins,
-- every blog link is re-pointed to it) so tags_name_lower_key still holds.
UPDATE "tags"
SET "name" = btrim(regexp_replace(regexp_replace("name", '^[\s,;]+|[\s,;]+$', '', 'g'), '\s+', ' ', 'g'))
WHERE "name" <> btrim(regexp_replace(regexp_replace("name", '^[\s,;]+|[\s,;]+$', '', 'g'), '\s+', ' ', 'g'))
  AND btrim(regexp_replace(regexp_replace("name", '^[\s,;]+|[\s,;]+$', '', 'g'), '\s+', ' ', 'g')) <> ''
  AND NOT EXISTS (
    SELECT 1 FROM "tags" o
    WHERE o."id" <> "tags"."id"
      AND lower(o."name") = lower(btrim(regexp_replace(regexp_replace("tags"."name", '^[\s,;]+|[\s,;]+$', '', 'g'), '\s+', ' ', 'g')))
  );

-- Rows whose clean name already belongs to another tag: move their blogs to
-- that tag, then drop them.
CREATE TEMP TABLE "_tag_sep_dupes" AS
SELECT t."id", k."id" AS "keep_id"
FROM "tags" t
JOIN "tags" k
  ON k."id" <> t."id"
 AND lower(k."name") = lower(btrim(regexp_replace(regexp_replace(t."name", '^[\s,;]+|[\s,;]+$', '', 'g'), '\s+', ' ', 'g')))
WHERE t."name" ~ '^[\s,;]|[\s,;]$';

INSERT INTO "blog_tags" ("blogId", "tagId")
SELECT bt."blogId", d."keep_id"
FROM "blog_tags" bt
JOIN "_tag_sep_dupes" d ON d."id" = bt."tagId"
ON CONFLICT DO NOTHING;

DELETE FROM "blog_tags" WHERE "tagId" IN (SELECT "id" FROM "_tag_sep_dupes");
DELETE FROM "tags" WHERE "id" IN (SELECT "id" FROM "_tag_sep_dupes");
DROP TABLE "_tag_sep_dupes";
