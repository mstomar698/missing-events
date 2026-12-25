-- Each built-in receiver checks signatures the way a real app would.
alter table relay.demo_receivers add column secret text not null default '';
