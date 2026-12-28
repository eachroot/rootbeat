SELECT NOT EXISTS (SELECT 1 FROM node WHERE length(trim(name)) NOT BETWEEN 1 AND 80 OR length(group_name)>80
  OR price<0 OR typeof(price) NOT IN ('integer','real') OR price>1e15
  OR typeof(traffic_limit)!='integer' OR traffic_limit<0 OR traffic_base NOT IN (1000,1024)
  OR public NOT IN (0,1) OR notify NOT IN (0,1) OR traffic_reset_day NOT BETWEEN 1 AND 31
  OR traffic_reset_time NOT BETWEEN 0 AND 86399 OR length(remark)>4096 OR length(public_remark)>4096
  OR length(ipv4_pin)>45 OR length(ipv6_pin)>45 OR length(country_pin)>3
  OR length(currency)>16 OR length(billing_cycle)>40 OR zone_seconds(billing_timezone,unixepoch()) IS NULL
  OR (expires_at IS NOT NULL AND date(expires_at) IS NOT expires_at))
