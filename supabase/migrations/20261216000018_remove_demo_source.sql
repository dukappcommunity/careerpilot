-- Remove the Lever demo board (sample postings such as "Test Posting", not real jobs) and its listings.
-- Already removed in production on 16 Dec 2026; this keeps any other environment the same.
-- Deleting the source also deletes its run history and source links (on delete cascade).
delete from public.opportunities where source_id in (select id from public.sources where key = 'lever:leverdemo');
delete from public.sources where key = 'lever:leverdemo';
