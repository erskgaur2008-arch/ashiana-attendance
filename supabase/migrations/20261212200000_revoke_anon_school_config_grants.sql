-- These school configuration tables are protected by authenticated-role
-- administrator/teacher RLS policies. Anonymous clients have no legitimate
-- read or write workflow for them, so remove inherited broad grants.
REVOKE ALL PRIVILEGES ON TABLE
  public.academic_sessions,
  public.exam_class_subjects,
  public.school_admit_card_settings,
  public.school_class_sections,
  public.school_class_subjects,
  public.school_classes,
  public.school_exams,
  public.school_subjects
FROM anon;
