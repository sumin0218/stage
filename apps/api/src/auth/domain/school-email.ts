// UC-30: a school email ends in .ac.kr with at least one name before it, such as khu.ac.kr.
// Emails arrive trimmed and lowercased. club_applications_school_email_check holds the same rule.
const schoolEmail = /^[^@\s]+@([a-z0-9-]+\.)+ac\.kr$/;

export function isSchoolEmail(email: string): boolean {
  return schoolEmail.test(email);
}
