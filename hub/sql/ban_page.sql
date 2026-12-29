-- Only the authenticated connection supplies ?1. Keep each page bounded and
-- rebuild pairs from validated fields, ignoring any extra envelope metadata.
INSERT INTO jail(id,published,page,rows)
 SELECT ?1,0,?2->>'page',
   (SELECT json_group_array(json_array(e.value->>0,e.value->>1))
    FROM json_each(?2,'$.rows') e)
 WHERE json_type(?2,'$.page')='integer' AND (?2->>'page') BETWEEN 0 AND 31
   AND json_type(?2,'$.last') IN ('true','false')
   AND json_type(?2,'$.rows')='array'
   AND json_array_length(?2,'$.rows') BETWEEN iif(?2->>'page'=0,0,1) AND 256
   AND (json_type(?2,'$.last')='true' OR
        (json_array_length(?2,'$.rows')=256 AND ?2->>'page'<31))
   AND (?2->>'page')=(SELECT count(*) FROM jail WHERE id=?1 AND published=0)
   AND NOT EXISTS (
     SELECT 1 FROM json_each(?2,'$.rows') e
     WHERE CASE WHEN e.type!='array' THEN 1 ELSE
       json_array_length(e.value)!=2 OR json_type(e.value,'$[0]')!='text'
       OR mask_ip(e.value->>0) IS NULL OR json_type(e.value,'$[1]')!='integer'
       OR (e.value->>1) NOT BETWEEN 0 AND 253402300799 END)
 RETURNING 1
