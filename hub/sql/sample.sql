-- EachRoot Monitor v1. The current connection owns its sequence and base.
UPDATE live SET
 seen=unixepoch(), first=coalesce(first,cast(?3 as integer)),
 cadence=CASE WHEN samples>0 THEN max(1,round((cast(?3 as integer)-first)/(1000.0*samples))) END,
 samples=samples+1,
 doc=json_object(
   'boot_id',coalesce(?2->>'$.base[0]',doc->>'boot_id'),
   'iface',coalesce(?2->>'$.base[1]',doc->>'iface'),
   'mem_total',coalesce(?2->>'$.base[2]',doc->>'mem_total'),
   'swap_total',coalesce(?2->>'$.base[3]',doc->>'swap_total'),
   'disk_total',coalesce(?2->>'$.base[4]',doc->>'disk_total'),
   'uptime',?2->>'$.data[0]', 'cpu',(?2->>'$.data[1]')/100.0,
   'load',json(?2->'$.data[2]'),
   'mem_used',?2->>'$.data[3]', 'swap_used',?2->>'$.data[4]', 'disk_used',?2->>'$.data[5]',
   'net_rx_total',?2->>'$.data[6]', 'net_tx_total',?2->>'$.data[7]',
   'net_rx',?2->>'$.data[8]', 'net_tx',?2->>'$.data[9]',
   'tcp',?2->>'$.data[10]', 'udp',?2->>'$.data[11]', 'procs',?2->>'$.data[12]')
 WHERE id=?1 AND json_type(?2,'$.seq')='integer' AND (?2->>'seq')=samples+1
   AND json_array_length(?2,'$.data')=13
   AND NOT EXISTS(SELECT 1 FROM json_each(?2,'$.data')
                  WHERE key!=2 AND (type!='integer' OR typeof(value)!='integer' OR value<0))
   AND (?2->>'$.data[1]')<=10000
   AND json_array_length(?2,'$.data[2]')=3
   AND NOT EXISTS(SELECT 1 FROM json_each(?2,'$.data[2]')
                  WHERE type NOT IN ('integer','real') OR value<0 OR value>1e308)
   AND ((samples>0 AND json_type(?2,'$.base') IS NULL) OR (
       json_array_length(?2,'$.base')=5
       AND json_type(?2,'$.base[0]')='text' AND length(?2->>'$.base[0]') BETWEEN 1 AND 80
       AND json_type(?2,'$.base[1]')='text' AND length(?2->>'$.base[1]')<=1024
       AND NOT EXISTS(SELECT 1 FROM json_each(?2,'$.base')
                      WHERE key>=2 AND (type!='integer' OR typeof(value)!='integer' OR value<0))))
 RETURNING id
