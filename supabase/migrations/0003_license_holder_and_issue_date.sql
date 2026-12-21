-- Name printed on the driving licence and the date it was issued.
-- Nullable so that applications sent before this change stay valid.

alter table public.driver_applications
  add column license_holder_name text
    check (license_holder_name is null or char_length(license_holder_name) between 2 and 100),
  add column license_issued_on date;

alter table public.driver_applications
  add constraint driver_applications_issue_before_expiry
    check (license_issued_on is null or license_issued_on < license_expiry);
