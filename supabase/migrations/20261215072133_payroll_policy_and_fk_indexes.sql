-- Keep SELECT authorization separate from write authorization to avoid
-- overlapping permissive policies. Add indexes for referenced foreign keys.

drop policy if exists payroll_components_write on public.payroll_components;
create policy payroll_components_insert on public.payroll_components for insert to authenticated
  with check ((select private.has_payroll_action('payroll_manage_settings')));
create policy payroll_components_update on public.payroll_components for update to authenticated
  using ((select private.has_payroll_action('payroll_manage_settings')))
  with check ((select private.has_payroll_action('payroll_manage_settings')));
create policy payroll_components_delete on public.payroll_components for delete to authenticated
  using ((select private.has_payroll_action('payroll_manage_settings')));

drop policy if exists payroll_structures_write on public.payroll_salary_structures;
create policy payroll_structures_insert on public.payroll_salary_structures for insert to authenticated
  with check ((select private.has_payroll_action('payroll_manage_salary')));
create policy payroll_structures_update on public.payroll_salary_structures for update to authenticated
  using ((select private.has_payroll_action('payroll_manage_salary')))
  with check ((select private.has_payroll_action('payroll_manage_salary')));
create policy payroll_structures_delete on public.payroll_salary_structures for delete to authenticated
  using ((select private.has_payroll_action('payroll_manage_salary')));

drop policy if exists payroll_structure_items_write on public.payroll_salary_structure_items;
create policy payroll_structure_items_insert on public.payroll_salary_structure_items for insert to authenticated
  with check ((select private.has_payroll_action('payroll_manage_salary')));
create policy payroll_structure_items_update on public.payroll_salary_structure_items for update to authenticated
  using ((select private.has_payroll_action('payroll_manage_salary')))
  with check ((select private.has_payroll_action('payroll_manage_salary')));
create policy payroll_structure_items_delete on public.payroll_salary_structure_items for delete to authenticated
  using ((select private.has_payroll_action('payroll_manage_salary')));

drop policy if exists payroll_profiles_write on public.payroll_employee_profiles;
create policy payroll_profiles_insert on public.payroll_employee_profiles for insert to authenticated
  with check ((select private.has_payroll_action('payroll_manage_salary')));
create policy payroll_profiles_update on public.payroll_employee_profiles for update to authenticated
  using ((select private.has_payroll_action('payroll_manage_salary')))
  with check ((select private.has_payroll_action('payroll_manage_salary')));
create policy payroll_profiles_delete on public.payroll_employee_profiles for delete to authenticated
  using ((select private.has_payroll_action('payroll_manage_salary')));

drop policy if exists payroll_leave_treatments_write on public.payroll_leave_treatments;
create policy payroll_leave_treatments_insert on public.payroll_leave_treatments for insert to authenticated
  with check ((select private.has_payroll_action('payroll_manage_settings')));
create policy payroll_leave_treatments_update on public.payroll_leave_treatments for update to authenticated
  using ((select private.has_payroll_action('payroll_manage_settings')))
  with check ((select private.has_payroll_action('payroll_manage_settings')));
create policy payroll_leave_treatments_delete on public.payroll_leave_treatments for delete to authenticated
  using ((select private.has_payroll_action('payroll_manage_settings')));

drop policy if exists payroll_statutory_rules_write on public.payroll_statutory_rules;
create policy payroll_statutory_rules_insert on public.payroll_statutory_rules for insert to authenticated
  with check ((select private.has_payroll_action('payroll_manage_settings')));
create policy payroll_statutory_rules_update on public.payroll_statutory_rules for update to authenticated
  using ((select private.has_payroll_action('payroll_manage_settings')))
  with check ((select private.has_payroll_action('payroll_manage_settings')));
create policy payroll_statutory_rules_delete on public.payroll_statutory_rules for delete to authenticated
  using ((select private.has_payroll_action('payroll_manage_settings')));

drop policy if exists payroll_permissions_admin_write on public.payroll_role_action_permissions;
create policy payroll_permissions_admin_insert on public.payroll_role_action_permissions for insert to authenticated
  with check ((select private.is_admin()));
create policy payroll_permissions_admin_update on public.payroll_role_action_permissions for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy payroll_permissions_admin_delete on public.payroll_role_action_permissions for delete to authenticated
  using ((select private.is_admin()));

create index if not exists payroll_adjustments_component_idx on public.payroll_adjustments(component_id);
create index if not exists payroll_approvals_run_idx on public.payroll_approvals(run_id);
create index if not exists payroll_employee_assignments_structure_idx on public.payroll_employee_assignments(structure_id);
create index if not exists payroll_exceptions_staff_idx on public.payroll_exceptions(staff_id);
create index if not exists payroll_run_employees_staff_idx on public.payroll_run_employees(staff_id);
create index if not exists payroll_run_lines_staff_idx on public.payroll_run_lines(staff_id);
create index if not exists payroll_salary_structure_items_component_idx on public.payroll_salary_structure_items(component_id);

notify pgrst,'reload schema';
