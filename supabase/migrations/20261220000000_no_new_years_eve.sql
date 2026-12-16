-- Friendsmas 2026: New Year's Eve (Dec 31) is no longer a pickable day.
-- Run this AFTER the other migrations. Safe to run more than once.
--
-- NOT VALID: the rule applies to every new or changed answer but does not
-- re-check (or touch) anything already saved. No data is deleted.
alter table public.availability drop constraint if exists availability_not_holiday;
alter table public.availability add constraint availability_not_holiday
  check (available_date not in (date '2026-12-25', date '2026-12-31', date '2027-01-01')) not valid;
