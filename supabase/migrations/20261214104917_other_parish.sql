-- Keep one shared reporting category. Each attendee's typed parish name
-- stays on registrations and never becomes a public directory entry.
insert into public.parishes (id, parish_name)
values ('247d9931-7c98-49b2-9a27-fab6ee42289f', 'Other');
