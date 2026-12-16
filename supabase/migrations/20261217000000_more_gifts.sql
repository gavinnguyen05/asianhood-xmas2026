-- Friendsmas 2026: allow up to 50 wishlist items (was 5).
-- Run this AFTER the other two migrations. Safe to run more than once.
alter table public.wishlist_items drop constraint if exists wishlist_items_position_check;
alter table public.wishlist_items add constraint wishlist_items_position_check
  check (position between 0 and 49);
