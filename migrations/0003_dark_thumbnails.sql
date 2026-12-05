-- A second preview rendered in Excalidraw's dark theme. Inverting the light one in CSS
-- would also invert photos and screenshots, which Excalidraw itself leaves alone.
ALTER TABLE boards ADD COLUMN thumbnail_dark BLOB;
ALTER TABLE boards ADD COLUMN thumbnail_dark_type TEXT;
