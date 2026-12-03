DELETE FROM crm_messages WHERE coalesce(trim(body),'')='' AND coalesce(message_type,'text')='text';
