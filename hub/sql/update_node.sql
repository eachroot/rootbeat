UPDATE node SET
 name=trim(coalesce(?2->>'name',name)),group_name=trim(coalesce(?2->>'group',group_name)),
 public=coalesce(?2->>'public',public),notify=coalesce(?2->>'notify',notify),
 price=coalesce(?2->>'price',price),currency=coalesce(?2->>'currency',currency),
 billing_cycle=coalesce(?2->>'billing_cycle',billing_cycle),
 expires_at=iif(json_type(?2,'$.expires_at') IS NULL,expires_at,nullif(?2->>'expires_at','')),
 remark=coalesce(?2->>'remark',remark),public_remark=coalesce(?2->>'public_remark',public_remark),
 traffic_limit=coalesce(?2->>'traffic_limit',traffic_limit),traffic_base=coalesce(?2->>'traffic_base',traffic_base),
 traffic_mode=coalesce(?2->>'traffic_mode',traffic_mode),
 traffic_reset_day=coalesce(?2->>'traffic_reset_day',traffic_reset_day),
 traffic_reset_time=coalesce(?2->>'traffic_reset_time',traffic_reset_time),
 billing_timezone=coalesce(?2->>'billing_timezone',billing_timezone),
 country_pin=coalesce(?2->>'country_pin',country_pin),ipv4_pin=coalesce(?2->>'ipv4_pin',ipv4_pin),
 ipv6_pin=coalesce(?2->>'ipv6_pin',ipv6_pin)
 WHERE id IN (SELECT value FROM json_each(?1) WHERE type='integer')
