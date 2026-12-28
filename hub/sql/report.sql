UPDATE live SET
 seen=unixepoch(), first=coalesce(first,cast(?3 as integer)),
 cadence=CASE WHEN samples>0 THEN max(1,round((cast(?3 as integer)-first)/(1000.0*samples))) END,
 samples=samples+1,
 boot_id=substr(coalesce(?2->>'boot_id',boot_id,''),1,80),
 iface=substr(coalesce(?2->>'iface',iface,''),1,1024),
 uptime=max(0,cast(?2->>'uptime' as integer)),
 cpu=min(100,max(0,cast(?2->>'cpu' as real))),
 load=json_array(cast(coalesce(?2->>'$.load[0]',0) as real),cast(coalesce(?2->>'$.load[1]',0) as real),cast(coalesce(?2->>'$.load[2]',0) as real)),
 mem_total=max(0,cast(coalesce(?2->>'mem_total',mem_total,0) as integer)),
 mem_used=max(0,cast(?2->>'mem_used' as integer)),
 swap_total=max(0,cast(coalesce(?2->>'swap_total',swap_total,0) as integer)),
 swap_used=max(0,cast(coalesce(?2->>'swap_used',0) as integer)),
 disk_total=max(0,cast(coalesce(?2->>'disk_total',disk_total,0) as integer)),
 disk_used=max(0,cast(coalesce(?2->>'disk_used',0) as integer)),
 net_rx_total=max(0,cast(coalesce(?2->>'net_rx_total',net_rx_total,0) as integer)),
 net_tx_total=max(0,cast(coalesce(?2->>'net_tx_total',net_tx_total,0) as integer)),
 net_rx=max(0,cast(coalesce(?2->>'net_rx',0) as integer)),
 net_tx=max(0,cast(coalesce(?2->>'net_tx',0) as integer)),
 tcp=max(0,cast(coalesce(?2->>'tcp',0) as integer)),
 udp=max(0,cast(coalesce(?2->>'udp',0) as integer)),
 procs=max(0,cast(coalesce(?2->>'procs',0) as integer))
 WHERE id=?1 AND json_type(?2,'$.uptime')='integer' AND json_type(?2,'$.cpu') IN ('integer','real')
 AND json_type(?2,'$.mem_used')='integer'
 RETURNING id
