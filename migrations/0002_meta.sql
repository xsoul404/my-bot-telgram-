-- Extra formatting options stored as JSON (spoiler, caption position, entities, media file ids, ...).
ALTER TABLE drafts ADD COLUMN meta TEXT;
ALTER TABLE posts ADD COLUMN meta TEXT;
ALTER TABLE scheduled_posts ADD COLUMN meta TEXT;
