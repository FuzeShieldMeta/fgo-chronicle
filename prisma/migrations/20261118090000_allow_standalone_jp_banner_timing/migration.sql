ALTER TABLE "BannerSourcePublication"
  DROP CONSTRAINT "BannerSourcePublication_timing_check",
  ADD CONSTRAINT "BannerSourcePublication_timing_check" CHECK (
    CASE
      WHEN "sourceKey" LIKE 'publisher:NA:pickup:%' THEN
        "timingAnchorFamilyId" IS NULL AND "timingAnchorRevision" IS NULL AND
        "sourceStartsAt" IS NULL AND "sourceEndsAt" IS NULL AND "appliedAnchorStartsAt" IS NULL AND
        (NOT ('TIMING'=ANY("ownedFields")) OR 'SOURCE'=ANY("ownedFields"))
      WHEN 'TIMING'=ANY("ownedFields") AND "timingAnchorFamilyId" IS NOT NULL THEN
        "timingAnchorRevision" IS NOT NULL AND "timingAnchorRevision" > 0
      WHEN 'TIMING'=ANY("ownedFields") THEN
        'SOURCE'=ANY("ownedFields") AND "sourceKey" LIKE 'publisher:JP:pickup:%' AND
        "timingAnchorRevision" IS NULL AND "appliedAnchorStartsAt" IS NULL AND
        "sourceStartsAt" IS NOT NULL AND "sourceEndsAt" IS NOT NULL AND "sourceEndsAt" > "sourceStartsAt"
      ELSE "timingAnchorFamilyId" IS NULL AND "timingAnchorRevision" IS NULL
    END
  );
