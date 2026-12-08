-- Manually reviewed manufacturer pages. Only model names and manufacturers are
-- recorded; no specifications or performance results are inferred.
--
-- Apply deliberately to the local catalogue database as catalog_service, not
-- as part of migrations or service startup. Existing (kind, slug) entries are
-- left untouched, including their status, sources, and other fields. A skipped
-- entry must be reviewed separately; it is never promoted by this script.
--
-- Batch review time (UTC), recorded when the listed sources were checked.
BEGIN;

DO $curation$
DECLARE
  item RECORD;
  inserted_device_id UUID;
  inserted_source_id UUID;
BEGIN
  FOR item IN
    SELECT * FROM (VALUES
      ('GPU', 'nvidia-geforce-rtx-4060', 'NVIDIA GeForce RTX 4060', 'NVIDIA', 'https://www.nvidia.com/en-us/geforce/graphics-cards/40-series/rtx-4060-4060ti/'),
      ('GPU', 'amd-radeon-rx-7600', 'AMD Radeon RX 7600', 'AMD', 'https://www.amd.com/en/products/graphics/desktops/radeon/7000-series/amd-radeon-rx-7600.html'),
      ('GPU', 'intel-arc-a770-graphics-16gb', 'Intel Arc A770 Graphics (16GB)', 'Intel', 'https://www.intel.com/content/www/us/en/products/sku/229151/intel-arc-a770-graphics-16gb/specifications.html'),
      ('CPU', 'intel-core-i5-12400', 'Intel Core i5-12400', 'Intel', 'https://www.intel.com/content/www/us/en/products/sku/134586/intel-core-i512400-processor-18m-cache-up-to-4-40-ghz/specifications.html'),
      ('CPU', 'amd-ryzen-5-7600', 'AMD Ryzen 5 7600', 'AMD', 'https://www.amd.com/en/products/processors/desktops/ryzen/7000-series/amd-ryzen-5-7600.html')
    ) AS records(kind, slug, name, manufacturer, source_url)
  LOOP
    INSERT INTO "Device" (id, kind, slug, name, manufacturer, status, "updatedAt")
    VALUES (gen_random_uuid(), item.kind::"DeviceKind", item.slug, item.name, item.manufacturer, 'PUBLISHED', CURRENT_TIMESTAMP)
    ON CONFLICT (kind, slug) DO NOTHING
    RETURNING id INTO inserted_device_id;

    IF FOUND THEN
      INSERT INTO "Source" (id, url, "retrievedAt", "verificationStatus")
      VALUES (gen_random_uuid(), item.source_url, TIMESTAMP '2026-12-08 13:21:33', 'VERIFIED')
      RETURNING id INTO inserted_source_id;

      INSERT INTO "DeviceSource" ("deviceId", "sourceId")
      VALUES (inserted_device_id, inserted_source_id);
      RAISE NOTICE 'Added %/%', item.kind, item.slug;
    ELSE
      RAISE NOTICE 'Skipped existing %/%', item.kind, item.slug;
    END IF;
  END LOOP;
END
$curation$;

COMMIT;
