-- Reverse of 2967.
drop trigger if exists zz_absence_reports_clocked_in_day on public.absence_reports;
drop trigger if exists zz_phone_check_ins_reported_day on public.phone_check_ins;
drop trigger if exists zz_attendance_days_reported_day on public.attendance_days;
drop function if exists public.guard_absence_report_day();
drop function if exists public.guard_phone_check_in_day();
drop function if exists public.guard_phone_record_day();
