create table if not exists public.public_admission_content (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug in ('admission-procedure','age-criteria','fee-structure','admission-notice','admission-form','admission-enquiry')),
  title text not null,
  body text not null default '',
  document_url text,
  academic_session text,
  is_published boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.public_admission_content enable row level security;
revoke all on public.public_admission_content from anon, authenticated;
grant all on public.public_admission_content to service_role;

insert into public.public_admission_content (slug,title,body,document_url,academic_session,is_published) values
('admission-procedure','Admission Procedure',
'Admission Procedure for Entry Level (Nursery): Admission is on a first come first served basis. Submit the completed admission form to the school office with an attested photocopy of the original birth certificate and two passport-size photographs.

Admission Procedure for other classes: Submit the School Leaving / Transfer Certificate from the school last attended, the progress report for the class last passed, and an attested photocopy of the original birth certificate.

For admission to Class IX, the student must also produce the Class VIII third-language pass certificate.

Please verify all details carefully before submission. The school website states that changes to basic details such as surname and date of birth will not be accepted later. 25% of entry-level seats are reserved for EWS students.',
null,null,true),
('age-criteria','Age Criteria',
'Age limit for admission by class (as on 31 March):

Pre Nursery — 2+ years
Nursery — 3+ years
L.KG — 4+ years
U.KG — 5+ years
Class I — 6+ years
Class II — 7+ years
Class III — 8+ years
Class IV — 9+ years
Class V — 10+ years
Class VI — 11+ years
Class VII — 12+ years
Class VIII — 13+ years
Class IX — 14+ years
Class X — 15+ years

The official website also identifies the 2026–27 Nursery notice age as 3+ years as on 31 March 2026. Confirm the applicable session and current school policy before applying.',
null,null,true),
('fee-structure','Fee Structure',
'Official fee structure for Session 2026–27:

Registration Fee — ₹2,000 (non-refundable)
Admission Fee — ₹25,000 (one-time charges at the time of admission)
Annual Charges — ₹5,000 (payable annually)

Monthly Tuition Fee 2026–27:
Play Way — ₹6,815
Nursery — ₹6,685
LKG & UKG — ₹6,059
Classes I to V — ₹6,426
Class VI — ₹6,685
Classes VII to X — ₹6,815

These amounts are reproduced from the school website’s 2026–27 fee document. Confirm the latest approved fee schedule with the school office before payment.',
'https://www.ashianapublicschool.com/storage/page_pdf/5f3O5cYsDHDlEZUefc807iyUudaS12p8aw99Vqsh.pdf','2026-27',true),
('admission-notice','Admission Notice',
'Official admission notices listed on the school website for academic session 2026–27:

1. Entry Class (Nursery) Admission Notice 2026–2027. The notice states that forms were available online and at the school reception from 8 December 2025. The stated last date for admission fee payment was 13 February 2026. Registration fee: ₹2,000 (non-refundable). Total seats: 100, including 25% reserved for RTE/EWS students. Admission was on a first come first served basis.

2. Admission Notice for Playway and Other Classes 2026–27 is also listed in the official website’s Recent Updates. The linked PDF could not be text-extracted during this update; upload or replace its verified details here before republishing.

The dates and amounts above belong to the 2026–27 notice and should not be reused for a later session without approval.',
'https://www.ashianapublicschool.com/storage/page_pdf/CERza3q0oDe3w6Ssyvf4KVShIJR3rH8Za2cuJXg8.pdf','2026-27',true),
('admission-form','Admission Form',
'The official Admission Form 2026–27 requests: admission class and effective month/year; child name; gender; religion; nationality; date of birth; Aadhaar / enrolment number; age as on 31 March 2026; category; residential address and contact numbers; father and mother details (qualification, occupation, organisation address and phone); guardian details where applicable; previous school and academic background; sibling details; and transport requirement.

Documents listed in the form instructions: self-attested birth certificate; relevant SC/ST/OBC certificate where applicable; previous-year report card/result for Class I and above; and School Leaving / Transfer Certificate.

The form includes an undertaking by parent/guardian and signature fields. The school’s original PDF is linked below; use the current session’s approved form.',
'https://www.ashianapublicschool.com/storage/page_pdf/4jlutssKcdoVTB55SdcX15ubZCMVEsuA9re0j49P.pdf','2026-27',true),
('admission-enquiry','Admission Enquiry',
'Parents and guardians can submit an enquiry with their name, mobile number, email, child’s name, class sought, address and message. Enquiries submitted through this form are sent to the existing Admission Leads workspace in the Admin Portal for school follow-up. Submitting an enquiry does not confirm admission or create a student account.',
null,null,true)
on conflict (slug) do update set title=excluded.title, body=excluded.body,
 document_url=excluded.document_url, academic_session=excluded.academic_session,
 is_published=excluded.is_published, updated_at=now();
