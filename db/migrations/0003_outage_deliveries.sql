-- A delivery can be caught in more than one outage; each outage keeps its own list.
create table relay.outage_deliveries (
  outage_id   bigint not null references relay.outages on delete cascade,
  delivery_id bigint not null references relay.deliveries on delete cascade,
  primary key (outage_id, delivery_id)
);
create index outage_deliveries_by_delivery on relay.outage_deliveries (delivery_id);

insert into relay.outage_deliveries (outage_id, delivery_id)
select outage_id, id from relay.deliveries where outage_id is not null;

alter table relay.deliveries drop column outage_id;
