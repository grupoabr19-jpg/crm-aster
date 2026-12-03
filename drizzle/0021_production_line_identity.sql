UPDATE production_import_lines
SET line_key = concat_ws(':',
  coalesce(nullif(record_data->>'item',''),'order'),
  coalesce(record_data->>'invoice',''),
  coalesce(record_data->>'quantity',''),
  coalesce(record_data->>'amount',''),
  coalesce(record_data->>'weight','')
);
