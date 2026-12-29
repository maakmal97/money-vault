-- when a sealed file was last put in the second bucket; empty until it is
ALTER TABLE file ADD COLUMN second_at TEXT;
