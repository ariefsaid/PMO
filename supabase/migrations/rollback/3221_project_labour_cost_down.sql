-- Reverse of 3221_project_labour_cost.sql: no labour cost of a project.
drop function public.project_labour_cost(uuid[], date, date);
drop function public.project_labour_cost_scoped(uuid[], date, date);
drop function public.project_labour_cost_core(uuid[], date, date);
