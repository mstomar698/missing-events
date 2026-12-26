-- The built-in apps can also refuse an event, as an app does when it dislikes the data.
alter table relay.demo_receivers drop constraint demo_receivers_mode_check;
alter table relay.demo_receivers add constraint demo_receivers_mode_check check (mode in ('ok', 'fail', 'reject', 'slow'));
