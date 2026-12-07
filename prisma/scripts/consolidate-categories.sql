-- One-time cleanup: collapse every category into the 28 final ones without
-- losing or orphaning any blog.
--
-- Run:  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/scripts/consolidate-categories.sql
-- Back up first:  pg_dump -t categories -t blog_categories "$DATABASE_URL" > categories_backup.sql
--
-- Everything runs in ONE transaction. If any check fails (an unmapped category
-- that still has blogs, a bad mapping target, a blog left without a category),
-- the script aborts with the list and NOTHING is changed.
--
-- Old categories whose lower(name) equals a final name are kept as-is (renamed
-- to the exact final spelling). Every other old category must appear in
-- `cat_map` below. Old categories with no blogs and no mapping are just deleted.
-- Note: heading/description/color of DELETED categories are lost; kept ones
-- retain theirs.

BEGIN;

CREATE TEMP TABLE final_cats (name text PRIMARY KEY, ord int NOT NULL) ON COMMIT DROP;
INSERT INTO final_cats (ord, name) VALUES
  (1,  'Artificial Intelligence & Automation'),
  (2,  'Digital Transformation'),
  (3,  'Cloud Computing & DevOps'),
  (4,  'Cybersecurity & Data Protection'),
  (5,  'Data Analytics & Business Intelligence'),
  (6,  'Data Backup & Recovery'),
  (7,  'Software Development'),
  (8,  'Web Development'),
  (9,  'UI/UX & Digital Experience'),
  (10, 'Software Testing & Quality Assurance'),
  (11, 'IT Infrastructure & Monitoring'),
  (12, 'IT Service Management (ITSM)'),
  (13, 'Internet of Things (IoT)'),
  (14, 'GIS & Geospatial Technology'),
  (15, 'Healthcare Technology'),
  (16, 'Hospitality Technology'),
  (17, 'Logistics & Supply Chain Technology'),
  (18, 'FinTech'),
  (19, 'Legal Technology'),
  (20, 'SaaS & Product Development'),
  (21, 'Cloud Storage & Data Management'),
  (22, 'Blockchain & Emerging Technologies'),
  (23, 'Business Process Outsourcing'),
  (24, 'File Management & Collaboration'),
  (25, 'Oil & Gas'),
  (26, 'Container Loading Optimization'),
  (27, 'Financial Services'),
  (28, 'IT Consulting'),
  -- Kept on request although not in the original 28 (0 blogs each today).
  (29, 'German Businesses'),
  (30, 'German Enterprises');

-- Old category -> final category. One target per old category.
CREATE TEMP TABLE cat_map (old_name text NOT NULL, final_name text NOT NULL) ON COMMIT DROP;
INSERT INTO cat_map (old_name, final_name) VALUES
  ('AI & Application Development', 'Artificial Intelligence & Automation'),
  ('AI & Automation', 'Artificial Intelligence & Automation'),
  ('AI & Chatbot Technology', 'Artificial Intelligence & Automation'),
  ('AI & Digital Transformation', 'Artificial Intelligence & Automation'),
  ('AI & Machine Learning', 'Artificial Intelligence & Automation'),
  ('AI & Sales Automation', 'Artificial Intelligence & Automation'),
  ('AI & Software Engineering', 'Artificial Intelligence & Automation'),
  ('AI Implementation', 'Artificial Intelligence & Automation'),
  ('Artificial Intelligence', 'Artificial Intelligence & Automation'),
  ('Automation & AI', 'Artificial Intelligence & Automation'),
  ('Enterprise AI & Data Security', 'Artificial Intelligence & Automation'),
  ('Enterprise AI & Digital Transformation', 'Artificial Intelligence & Automation'),
  ('App Development & Digital Transformation', 'Digital Transformation'),
  ('Automation & Digital Transformation', 'Digital Transformation'),
  ('Backup Agent', 'Data Backup & Recovery'),
  ('Backup and Recovery', 'Data Backup & Recovery'),
  ('Immutable Backup', 'Data Backup & Recovery'),
  ('Incremental Backup', 'Data Backup & Recovery'),
  ('Server Backup', 'Data Backup & Recovery'),
  ('Data Protection & Backup', 'Data Backup & Recovery'),
  ('Disaster Recovery', 'Data Backup & Recovery'),
  ('Business Intelligence', 'Data Analytics & Business Intelligence'),
  ('Data Analytics', 'Data Analytics & Business Intelligence'),
  ('Cloud & DevOps', 'Cloud Computing & DevOps'),
  ('Cloud & Infrastructure', 'Cloud Computing & DevOps'),
  ('Cloud Computing', 'Cloud Computing & DevOps'),
  ('Cloud Computing & Data Protection', 'Cloud Computing & DevOps'),
  ('Cloud Computing & Infrastructure', 'Cloud Computing & DevOps'),
  ('Cloud Computing & Migration', 'Cloud Computing & DevOps'),
  ('DevOps', 'Cloud Computing & DevOps'),
  ('DevOps & Automation', 'Cloud Computing & DevOps'),
  ('DevOps & Cloud Computing', 'Cloud Computing & DevOps'),
  ('DevOps & Cloud Engineering', 'Cloud Computing & DevOps'),
  ('DevOps & Cloud Operations', 'Cloud Computing & DevOps'),
  ('DevOps & Infrastructure', 'Cloud Computing & DevOps'),
  ('DevOps & Infrastructure Automation', 'Cloud Computing & DevOps'),
  ('Cloud Storage & File Management', 'Cloud Storage & Data Management'),
  ('Cloud Storage & Security', 'Cloud Storage & Data Management'),
  ('Cybersecurity', 'Cybersecurity & Data Protection'),
  ('Cybersecurity & Authentication', 'Cybersecurity & Data Protection'),
  ('Cybersecurity & Identity Access Management', 'Cybersecurity & Data Protection'),
  ('Enterprise Software', 'Software Development'),
  ('Mobile App Development & Security', 'Software Development'),
  ('Software Development & App Development', 'Software Development'),
  ('Software Development & Digital Transformation', 'Software Development'),
  ('Software Development & Engineering', 'Software Development'),
  ('Software Development & Technology Consulting', 'Software Development'),
  ('Technology', 'IT Consulting'),
  ('Fintech & Digital Transformation', 'FinTech'),
  ('Fleet Management & Logistics', 'Logistics & Supply Chain Technology'),
  ('Logistics & Fleet Management', 'Logistics & Supply Chain Technology'),
  ('Logistics & Transportation', 'Logistics & Supply Chain Technology'),
  ('Logistics & Transportation Technology', 'Logistics & Supply Chain Technology'),
  ('Logistics Technology', 'Logistics & Supply Chain Technology'),
  ('GIS & Geospatial Solutions', 'GIS & Geospatial Technology'),
  ('Healthcare', 'Healthcare Technology'),
  ('Industrial IoT & Infrastructure Monitoring', 'Internet of Things (IoT)'),
  ('Internet of Things (IoT) & Connected Systems', 'Internet of Things (IoT)'),
  ('IoT & Connected Technology', 'Internet of Things (IoT)'),
  ('IT Infrastructure & Observability', 'IT Infrastructure & Monitoring'),
  ('IT Infrastructure Monitoring & IT Service Management', 'IT Infrastructure & Monitoring'),
  ('IT Service Management', 'IT Service Management (ITSM)'),
  ('Quality Assurance', 'Software Testing & Quality Assurance'),
  ('Software Testing', 'Software Testing & Quality Assurance'),
  ('SaaS Development', 'SaaS & Product Development'),
  ('UI/UX Design', 'UI/UX & Digital Experience'),
  ('UI/UX Design & Product Experience', 'UI/UX & Digital Experience'),
  ('UI/UX Design & Product Strategy', 'UI/UX & Digital Experience'),
  ('UI/UX Design & Research', 'UI/UX & Digital Experience'),
  ('Web Development & Digital Transformation', 'Web Development');


CREATE TEMP TABLE before_stats ON COMMIT DROP AS
SELECT
  (SELECT count(*) FROM blogs) AS total_blogs,
  (SELECT count(*) FROM blogs b WHERE NOT EXISTS
     (SELECT 1 FROM blog_categories bc WHERE bc."blogId" = b.id)) AS blogs_without_category;

-- Guard: every mapping target must be one of the 28 (catches typos).
DO $$
DECLARE bad text;
BEGIN
  SELECT string_agg(DISTINCT m.final_name, ', ') INTO bad
  FROM cat_map m LEFT JOIN final_cats f ON f.name = m.final_name
  WHERE f.name IS NULL;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'cat_map targets that are not final categories: %', bad;
  END IF;
END $$;

CREATE TEMP TABLE resolved ON COMMIT DROP AS
SELECT c.id, c.name,
       (SELECT count(*) FROM blog_categories bc WHERE bc."categoryId" = c.id) AS blog_count,
       coalesce(f.name, m.final_name) AS final_name
FROM categories c
LEFT JOIN final_cats f ON lower(f.name) = lower(c.name)
LEFT JOIN cat_map   m ON lower(m.old_name) = lower(c.name);

-- Stop point: any category with blogs that has nowhere to go.
DO $$
DECLARE unmapped text;
BEGIN
  SELECT string_agg(format('%s (%s blogs)', name, blog_count), E'\n  ' ORDER BY name)
    INTO unmapped
  FROM resolved WHERE final_name IS NULL AND blog_count > 0;
  IF unmapped IS NOT NULL THEN
    RAISE EXCEPTION E'Unmapped categories that still have blogs - add them to cat_map:\n  %', unmapped;
  END IF;
END $$;

-- Park the slugs of categories that will be deleted so new final categories
-- can take their slugs (e.g. an old "fintech") without a unique clash.
UPDATE categories SET slug = slug || '-old-' || left(id, 8)
WHERE id IN (SELECT id FROM resolved
             WHERE final_name IS NULL OR lower(name) <> lower(final_name));

-- Canonical spelling for categories that already exist under a final name.
UPDATE categories c SET name = r.final_name, "updatedAt" = now()
FROM resolved r
WHERE r.id = c.id AND lower(r.name) = lower(r.final_name) AND c.name <> r.final_name;

-- Create any final categories that don't exist yet.
INSERT INTO categories (id, name, slug, "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, f.name,
       trim(both '-' from regexp_replace(lower(f.name), '[^a-z0-9]+', '-', 'g')),
       now(), now()
FROM final_cats f
WHERE NOT EXISTS (SELECT 1 FROM categories c WHERE lower(c.name) = lower(f.name));

-- Re-point every blog link to the final category (duplicates collapse).
INSERT INTO blog_categories ("blogId", "categoryId")
SELECT DISTINCT bc."blogId", keep.id
FROM blog_categories bc
JOIN resolved r ON r.id = bc."categoryId"
JOIN categories keep ON lower(keep.name) = lower(r.final_name)
WHERE keep.id <> bc."categoryId"
ON CONFLICT DO NOTHING;

DELETE FROM blog_categories
WHERE "categoryId" IN (SELECT id FROM categories WHERE lower(name) NOT IN (SELECT lower(name) FROM final_cats));

DELETE FROM categories WHERE lower(name) NOT IN (SELECT lower(name) FROM final_cats);

-- Final verification; any failure rolls everything back.
DO $$
DECLARE b before_stats%ROWTYPE; n int; orphan int;
BEGIN
  SELECT * INTO b FROM before_stats;

  SELECT count(*) INTO n FROM categories;
  IF n <> 30 THEN RAISE EXCEPTION 'Expected 30 categories, found %', n; END IF;

  SELECT count(*) INTO n FROM blogs;
  IF n <> b.total_blogs THEN RAISE EXCEPTION 'Blog count changed: % -> %', b.total_blogs, n; END IF;

  SELECT count(*) INTO orphan FROM blogs x WHERE NOT EXISTS
    (SELECT 1 FROM blog_categories bc WHERE bc."blogId" = x.id);
  IF orphan > b.blogs_without_category THEN
    RAISE EXCEPTION 'Blogs without a category rose: % -> %', b.blogs_without_category, orphan;
  END IF;
END $$;

SELECT c.name, c.slug, count(bc."blogId") AS blogs
FROM categories c LEFT JOIN blog_categories bc ON bc."categoryId" = c.id
GROUP BY c.id ORDER BY c.name;

COMMIT;
