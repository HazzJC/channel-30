-- Replace the former keyword/creator feed reversibly, preserving ratings and guest links.
UPDATE videos SET discovery_enabled=0 WHERE demo=0 AND source!='guest' AND source NOT LIKE 'playlist:haiku-v1:%';
UPDATE meta SET value=value+1 WHERE key='catalogue_version';
