-- Independent reference query. Input stays(pid, source, status, class, admitted, discharged).
-- Timestamp columns are ISO-8601 UTC. No chart text, note index, or labels are in scope.
WITH finished AS (
  SELECT pid, source, admitted, discharged,
         unixepoch(admitted) AS start_s, unixepoch(discharged) AS end_s
    FROM stays
   WHERE status='finished' AND class='IMP'
     AND unixepoch(admitted) <= unixepoch(discharged)
), index_candidates AS (
  SELECT *, row_number() OVER (PARTITION BY pid ORDER BY end_s,source) AS rn
    FROM finished
   WHERE end_s >= unixepoch('2026-01-01T00:00:00Z')
     AND end_s <  unixepoch('2026-02-01T00:00:00Z')
), first_returns AS (
  SELECT a.pid, a.source AS index_source, a.discharged,
         b.source AS readmission, b.admitted AS readmitted,
         row_number() OVER (PARTITION BY a.pid ORDER BY b.start_s,b.source) AS choice
    FROM index_candidates a JOIN finished b ON a.pid=b.pid
   WHERE a.rn=1 AND a.source<>b.source
     AND b.start_s > a.end_s AND b.start_s <= a.end_s + 30*86400
)
SELECT pid, index_source, discharged, readmission, readmitted
  FROM first_returns WHERE choice=1 ORDER BY pid;
