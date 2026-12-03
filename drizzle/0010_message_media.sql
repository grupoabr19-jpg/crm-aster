ALTER TABLE crm_messages ADD COLUMN IF NOT EXISTS message_type varchar(32) NOT NULL DEFAULT 'text';
ALTER TABLE crm_messages ADD COLUMN IF NOT EXISTS media_url text;
ALTER TABLE crm_messages ADD COLUMN IF NOT EXISTS reaction_emoji varchar(32);
