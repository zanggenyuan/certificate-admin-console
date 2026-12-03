Q1
there are several problems, 
first, if both new and old version co-exist during the deployment, and old write the the old column, new to the new column, during the deployment the data inconsistency happens
second, the drop display_name action happens in the same deployment, this will cause problem, if it happens before all the old versions retire, then it will cause sql failure in the old version, thus fail the request
third, it's impossible to roll back, since the old column is deleted
proposed steps: multiple rolling out steps
- add new column to the database
- a new release: new version of service should be compatible with the old, like double write to both new and old columns
- then a backfill is also needed, move the content of the old column to the new, to make those existing data consistent
- at this time, both columns consist, then release another version, only write to the new column
- at this time the old column is not used any longer, then depreciated the column from the database
then each step is compatible with previous, rolling back is a reverse op
Q2
first, reducing the TTL doesn't solve this "stale data write" problem, and it will also underperform the function of why cache is used. even reduced to 5, at that time window, dirty data may still be written.
the root cause is that the req A doesn't know the req B has written a lastest value which invalidates  its cache value, delete operation leave nothing in the cache, so req A has no way to know it.
the solve is to leave a tombstone or a value version number in the cache, also the atomic operation should be used
even the revocation of a cert should also write into the cache a flag, like: cert revoked, and each op to the cache should check before write (atomic op: "compare and write" or sth is offered in redis)
by doing that, if the the cert is revoked, then req A will abort the write op to cache, so the dirty data is prevented
Q3
this is cascading failure in micro-service architecture, the effect of retries also amplify the problems
first, after the service B caught something, the latency rised to 2s, then in the service A, it will for sure hit the timeout limit, the 100ms, adding the effect of 3 retries, it will add to 400ms for each request to wait, the waiting requests will still hold the resources, until 400ms expires, so both new-coming requests ( to related and unrelated endpoints) will be impacted by the exhausting of resources or can't find a available workers.
the solve is to isolate the resource of "easy to fail" endpoints like /report from the others, like, we only allow 20/50 workers to deal with /report endpoint, so even this situation happens again, those unrelated may still survive by those isolated resources, we could also retry with some jitter to prevent requests stampede to service B, the stampede will make the situation of B more severe. we could also add some degradations when the B is unhealthy, if possible
when B is unhealthy, if the degradation is possible, we return directly from service A the degradation result with code 2XX, with degradation status specified.
if the degradation is impossible, instead of retries 3 times, we retries maybe only one time and then return with code 5XX, specify the failure reason.
---
To be honest, I used more than 15 minutes, I also took some time when the agent was running.
