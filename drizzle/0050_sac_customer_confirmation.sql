ALTER TABLE crm_delivery_confirmations
  DROP CONSTRAINT IF EXISTS crm_delivery_confirmations_issue_status_check;

ALTER TABLE crm_delivery_confirmations
  ADD CONSTRAINT crm_delivery_confirmations_issue_status_check
  CHECK (issue_status IN ('not_applicable', 'awaiting_details', 'awaiting_customer', 'open', 'resolved'));
