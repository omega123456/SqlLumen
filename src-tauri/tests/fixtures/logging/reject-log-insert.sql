CREATE TRIGGER reject_sample_log
BEFORE INSERT ON log_entries
WHEN NEW.message = 'rejected sample'
BEGIN
    SELECT RAISE(ABORT, 'log insert rejected by test fixture');
END;
