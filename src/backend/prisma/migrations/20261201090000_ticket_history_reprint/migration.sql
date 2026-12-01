-- C28: lần in lại vé ghi vào ticket_history (event_type = 'reprint').
ALTER TABLE ticket_history DROP CONSTRAINT ticket_history_event_chk;
ALTER TABLE ticket_history ADD CONSTRAINT ticket_history_event_chk CHECK (event_type IN
  ('migrated', 'book', 'edit', 'add_group', 'sell', 'split_sell', 'cancel_seat', 'transfer', 'restore', 'rebook', 'refund', 'assign_pickup', 'reprint'));
