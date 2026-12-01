-- #3123: a task's proof may be an email file (.eml, .msg).
update storage.buckets set allowed_mime_types = array[
    'application/pdf', 'image/png', 'image/jpeg', 'image/webp',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'message/rfc822', 'application/vnd.ms-outlook']
  where id = 'task-proofs';
